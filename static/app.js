/**
 * System Design Interview Assistant
 * Main application logic
 */

import { initCanvas, initSimpleCanvas } from './canvas.js';

// State
let ws = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let interviewStarted = false;
let timerInterval = null;
let timeRemaining = 45 * 60; // 45 minutes in seconds

// DOM Elements
const problemSelect = document.getElementById('problem-select');
const customProblemGroup = document.getElementById('custom-problem-group');
const customProblem = document.getElementById('custom-problem');
const senioritySelect = document.getElementById('seniority-select');
const timerDisplay = document.getElementById('timer');
const startBtn = document.getElementById('start-btn');
const endBtn = document.getElementById('end-btn');
const recordingSection = document.getElementById('recording-section');
const recordBtn = document.getElementById('record-btn');
const recordingIndicator = document.getElementById('recording-indicator');
const recordingStatusText = document.getElementById('recording-status-text');
const chatContainer = document.getElementById('chat-container');
const evaluationSection = document.getElementById('evaluation-section');
const evaluationContent = document.getElementById('evaluation-content');
const exportBtn = document.getElementById('export-btn');
const aiAudio = document.getElementById('ai-audio');

// Initialize
async function init() {
    // Load problems
    await loadProblems();

    // Initialize canvas
    const canvasLoaded = await initCanvas();
    if (!canvasLoaded) {
        initSimpleCanvas();
    }

    // Connect WebSocket
    connectWebSocket();

    // Setup event listeners
    setupEventListeners();
}

// Load problems from API
async function loadProblems() {
    try {
        const response = await fetch('/api/problems');
        const data = await response.json();

        problemSelect.innerHTML = '<option value="">Select a problem...</option>';
        problemSelect.innerHTML += '<option value="custom">Custom Problem</option>';

        data.problems.forEach(problem => {
            const option = document.createElement('option');
            option.value = problem.id;
            option.textContent = problem.name;
            problemSelect.appendChild(option);
        });
    } catch (error) {
        console.error('Failed to load problems:', error);
        problemSelect.innerHTML = '<option value="custom">Custom Problem</option>';
    }
}

// WebSocket connection
function connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.onopen = () => {
        console.log('WebSocket connected');
    };

    ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        handleServerMessage(data);
    };

    ws.onclose = () => {
        console.log('WebSocket disconnected');
        // Attempt to reconnect after 3 seconds
        setTimeout(connectWebSocket, 3000);
    };

    ws.onerror = (error) => {
        console.error('WebSocket error:', error);
    };
}

// Handle messages from server
function handleServerMessage(data) {
    switch (data.type) {
        case 'transcript':
            addChatMessage('candidate', data.text);
            break;

        case 'ai_response':
            addChatMessage('interviewer', data.text);
            if (data.audio) {
                playAudio(data.audio);
            }
            break;

        case 'evaluation':
            showEvaluation(data.data);
            break;

        case 'export_data':
            downloadExport(data.data);
            break;
    }
}

// Setup event listeners
function setupEventListeners() {
    // Problem selection
    problemSelect.addEventListener('change', () => {
        customProblemGroup.style.display =
            problemSelect.value === 'custom' ? 'block' : 'none';
    });

    // Start interview
    startBtn.addEventListener('click', startInterview);

    // End interview
    endBtn.addEventListener('click', endInterview);

    // Record button (push-to-talk)
    recordBtn.addEventListener('mousedown', startRecording);
    recordBtn.addEventListener('mouseup', stopRecording);
    recordBtn.addEventListener('mouseleave', stopRecording);

    // Touch support for mobile
    recordBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        startRecording();
    });
    recordBtn.addEventListener('touchend', (e) => {
        e.preventDefault();
        stopRecording();
    });

    // Keyboard shortcut (space bar to talk)
    document.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && interviewStarted && !isRecording) {
            e.preventDefault();
            startRecording();
        }
    });
    document.addEventListener('keyup', (e) => {
        if (e.code === 'Space' && isRecording) {
            e.preventDefault();
            stopRecording();
        }
    });

    // Export button
    exportBtn.addEventListener('click', () => {
        ws.send(JSON.stringify({ type: 'export' }));
    });
}

// Start interview
function startInterview() {
    const problemId = problemSelect.value;
    const customProblemText = customProblem.value;
    const seniority = senioritySelect.value;

    if (!problemId && !customProblemText) {
        alert('Please select a problem or enter a custom problem.');
        return;
    }

    // Send start message
    ws.send(JSON.stringify({
        type: 'start_interview',
        problem_id: problemId !== 'custom' ? problemId : null,
        custom_problem: problemId === 'custom' ? customProblemText : null,
        seniority: seniority
    }));

    // Update UI
    interviewStarted = true;
    startBtn.disabled = true;
    endBtn.disabled = false;
    problemSelect.disabled = true;
    customProblem.disabled = true;
    senioritySelect.disabled = true;
    recordingSection.style.display = 'flex';

    // Start timer
    startTimer();

    // Request microphone permission
    requestMicrophoneAccess();
}

// End interview
function endInterview() {
    // Stop timer
    stopTimer();

    // Send end message
    ws.send(JSON.stringify({ type: 'end_interview' }));

    // Update UI
    interviewStarted = false;
    recordingSection.style.display = 'none';
    endBtn.disabled = true;

    // Show loading in evaluation
    evaluationSection.style.display = 'block';
    evaluationContent.innerHTML = `
        <div class="loading">
            <div class="loading-spinner"></div>
            <span>Generating evaluation...</span>
        </div>
    `;
}

// Timer functions
function startTimer() {
    timeRemaining = 45 * 60;
    updateTimerDisplay();

    timerInterval = setInterval(() => {
        timeRemaining--;
        updateTimerDisplay();

        if (timeRemaining <= 0) {
            stopTimer();
            endInterview();
        }
    }, 1000);
}

function stopTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

function updateTimerDisplay() {
    const minutes = Math.floor(timeRemaining / 60);
    const seconds = timeRemaining % 60;
    timerDisplay.textContent =
        `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;

    // Update color based on time remaining
    timerDisplay.classList.remove('warning', 'danger');
    if (timeRemaining <= 5 * 60) {
        timerDisplay.classList.add('danger');
    } else if (timeRemaining <= 10 * 60) {
        timerDisplay.classList.add('warning');
    }
}

// Audio recording
async function requestMicrophoneAccess() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream, {
            mimeType: 'audio/webm;codecs=opus'
        });

        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                audioChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = async () => {
            // Combine chunks and send
            const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
            audioChunks = [];

            // Convert to base64 and send
            const reader = new FileReader();
            reader.onloadend = () => {
                const base64 = reader.result.split(',')[1];
                ws.send(JSON.stringify({
                    type: 'audio_chunk',
                    audio: base64
                }));
                ws.send(JSON.stringify({ type: 'audio_complete' }));
            };
            reader.readAsDataURL(audioBlob);
        };

        console.log('Microphone access granted');
    } catch (error) {
        console.error('Microphone access denied:', error);
        alert('Microphone access is required for the interview. Please grant permission and refresh.');
    }
}

function startRecording() {
    if (!mediaRecorder || isRecording) return;

    isRecording = true;
    audioChunks = [];
    mediaRecorder.start();

    // Update UI
    recordBtn.classList.add('recording');
    recordingIndicator.classList.add('active');
    recordingStatusText.textContent = 'Recording...';
}

function stopRecording() {
    if (!mediaRecorder || !isRecording) return;

    isRecording = false;
    mediaRecorder.stop();

    // Update UI
    recordBtn.classList.remove('recording');
    recordingIndicator.classList.remove('active');
    recordingStatusText.textContent = 'Processing...';

    // Reset status after a moment
    setTimeout(() => {
        if (!isRecording) {
            recordingStatusText.textContent = 'Click to speak';
        }
    }, 2000);
}

// Chat functions
function addChatMessage(role, text) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `chat-message ${role}`;

    const roleLabel = role === 'interviewer' ? 'Interviewer' : 'You';

    messageDiv.innerHTML = `
        <div class="role">${roleLabel}</div>
        <div class="content">${text}</div>
    `;

    chatContainer.appendChild(messageDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

// Audio playback
function playAudio(base64Audio) {
    const audioBlob = base64ToBlob(base64Audio, 'audio/mpeg');
    const audioUrl = URL.createObjectURL(audioBlob);

    aiAudio.src = audioUrl;
    aiAudio.play().catch(error => {
        console.error('Audio playback failed:', error);
    });
}

function base64ToBlob(base64, mimeType) {
    const byteCharacters = atob(base64);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    return new Blob([byteArray], { type: mimeType });
}

// Evaluation display
function showEvaluation(data) {
    if (data.error) {
        evaluationContent.innerHTML = `<p style="color: var(--accent-danger);">Error: ${data.error}</p>`;
        return;
    }

    // Convert markdown-like text to HTML
    let html = data.evaluation
        .replace(/## (.*)/g, '<h2>$1</h2>')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br>');

    evaluationContent.innerHTML = html;
}

// Export functionality
function downloadExport(data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `interview-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', init);
