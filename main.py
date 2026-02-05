"""
AI System Design Interview Assistant
FastAPI backend with Whisper transcription, Claude AI, and ElevenLabs TTS
"""

import os
import json
import asyncio
import tempfile
import base64
from pathlib import Path
from typing import Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from dotenv import load_dotenv
import whisper
import anthropic
from elevenlabs import ElevenLabs

load_dotenv()

# Configuration
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY")
ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY")
ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "Rachel")

# Global state
whisper_model = None
claude_client = None
elevenlabs_client = None

# Load prompts
PROMPTS_DIR = Path(__file__).parent / "prompts"
PROBLEMS_DIR = Path(__file__).parent / "problems"


def load_prompt(name: str) -> str:
    """Load a prompt file from the prompts directory."""
    path = PROMPTS_DIR / f"{name}.md"
    if path.exists():
        return path.read_text()
    return ""


def load_problems() -> dict:
    """Load the problem bank."""
    path = PROBLEMS_DIR / "bank.json"
    if path.exists():
        return json.loads(path.read_text())
    return {"problems": []}


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize models on startup."""
    global whisper_model, claude_client, elevenlabs_client

    print("Loading Whisper model (base.en)...")
    whisper_model = whisper.load_model("base.en")
    print("Whisper model loaded.")

    if ANTHROPIC_API_KEY:
        claude_client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
        print("Claude client initialized.")
    else:
        print("WARNING: ANTHROPIC_API_KEY not set")

    if ELEVENLABS_API_KEY:
        elevenlabs_client = ElevenLabs(api_key=ELEVENLABS_API_KEY)
        print("ElevenLabs client initialized.")
    else:
        print("WARNING: ELEVENLABS_API_KEY not set")

    yield


app = FastAPI(title="System Design Interview Assistant", lifespan=lifespan)

# Mount static files
app.mount("/static", StaticFiles(directory="static"), name="static")


@app.get("/")
async def root():
    """Serve the main HTML page."""
    return FileResponse("static/index.html")


@app.get("/api/problems")
async def get_problems():
    """Return the problem bank."""
    return load_problems()


class InterviewSession:
    """Manages state for an interview session."""

    def __init__(self):
        self.problem: Optional[dict] = None
        self.seniority: str = "senior"
        self.transcript: list[dict] = []
        self.current_phase: str = "requirements"
        self.started: bool = False
        self.audio_buffer: bytes = b""

    def add_message(self, role: str, content: str):
        """Add a message to the transcript."""
        self.transcript.append({"role": role, "content": content})

    def get_conversation_for_claude(self) -> list[dict]:
        """Format transcript for Claude API."""
        messages = []
        for msg in self.transcript:
            role = "user" if msg["role"] == "candidate" else "assistant"
            messages.append({"role": role, "content": msg["content"]})
        return messages


# Active sessions (websocket -> session)
sessions: dict[WebSocket, InterviewSession] = {}


async def transcribe_audio(audio_data: bytes) -> str:
    """Transcribe audio using Whisper."""
    if not whisper_model:
        return "[Whisper not loaded]"

    # Write to temp file
    with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as f:
        f.write(audio_data)
        temp_path = f.name

    try:
        # Run transcription in thread pool
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(
            None,
            lambda: whisper_model.transcribe(temp_path, fp16=False)
        )
        return result["text"].strip()
    finally:
        os.unlink(temp_path)


async def get_ai_response(session: InterviewSession) -> str:
    """Get response from Claude."""
    if not claude_client:
        return "[Claude not configured]"

    system_prompt = load_prompt("interviewer")

    # Add context about current interview
    context = f"""
Current Problem: {session.problem.get('name', 'Custom') if session.problem else 'Not selected'}
Problem Description: {session.problem.get('description', '') if session.problem else ''}
Seniority Level: {session.seniority}
Current Phase: {session.current_phase}

Functional Requirements Hint: {session.problem.get('functional_requirements', []) if session.problem else []}
Scale Hints: {session.problem.get('scale_hints', '') if session.problem else ''}
"""

    full_system = system_prompt + "\n\n---\n\n" + context

    messages = session.get_conversation_for_claude()

    response = claude_client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=1024,
        system=full_system,
        messages=messages
    )

    return response.content[0].text


async def synthesize_speech(text: str) -> Optional[bytes]:
    """Convert text to speech using ElevenLabs."""
    if not elevenlabs_client:
        return None

    try:
        audio_generator = elevenlabs_client.text_to_speech.convert(
            voice_id=ELEVENLABS_VOICE_ID,
            text=text,
            model_id="eleven_turbo_v2_5"
        )
        # Collect all chunks
        audio_bytes = b"".join(audio_generator)
        return audio_bytes
    except Exception as e:
        print(f"ElevenLabs error: {e}")
        return None


async def evaluate_interview(session: InterviewSession) -> dict:
    """Generate evaluation at end of interview."""
    if not claude_client:
        return {"error": "Claude not configured"}

    evaluator_prompt = load_prompt("evaluator")

    # Format transcript
    transcript_text = "\n".join([
        f"{msg['role'].upper()}: {msg['content']}"
        for msg in session.transcript
    ])

    evaluation_request = f"""
Problem: {session.problem.get('name', 'Custom') if session.problem else 'Unknown'}
Seniority Level: {session.seniority}

TRANSCRIPT:
{transcript_text}

Please evaluate this interview.
"""

    response = claude_client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=2048,
        system=evaluator_prompt,
        messages=[{"role": "user", "content": evaluation_request}]
    )

    return {"evaluation": response.content[0].text}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """WebSocket endpoint for real-time communication."""
    await websocket.accept()
    session = InterviewSession()
    sessions[websocket] = session

    try:
        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type")

            if msg_type == "start_interview":
                # Initialize interview
                problem_id = data.get("problem_id")
                custom_problem = data.get("custom_problem")
                session.seniority = data.get("seniority", "senior")

                if problem_id and problem_id != "custom":
                    problems = load_problems()
                    session.problem = next(
                        (p for p in problems["problems"] if p["id"] == problem_id),
                        None
                    )
                elif custom_problem:
                    session.problem = {
                        "id": "custom",
                        "name": "Custom Problem",
                        "description": custom_problem,
                        "functional_requirements": [],
                        "scale_hints": ""
                    }

                session.started = True

                # Generate opening message
                opening = f"Welcome! Today we'll be working on: {session.problem['name'] if session.problem else 'a system design problem'}. "
                opening += "Let's start by understanding the requirements. Can you tell me how you interpret this problem and what clarifying questions you have?"

                session.add_message("interviewer", opening)

                # Synthesize and send
                audio = await synthesize_speech(opening)

                await websocket.send_json({
                    "type": "ai_response",
                    "text": opening,
                    "audio": base64.b64encode(audio).decode() if audio else None
                })

            elif msg_type == "audio_chunk":
                # Receive audio data
                audio_b64 = data.get("audio")
                if audio_b64:
                    session.audio_buffer += base64.b64decode(audio_b64)

            elif msg_type == "audio_complete":
                # Transcribe complete audio
                if session.audio_buffer:
                    transcript = await transcribe_audio(session.audio_buffer)
                    session.audio_buffer = b""

                    if transcript:
                        # Add to session
                        session.add_message("candidate", transcript)

                        # Send transcript to client
                        await websocket.send_json({
                            "type": "transcript",
                            "text": transcript
                        })

                        # Get AI response
                        ai_response = await get_ai_response(session)
                        session.add_message("interviewer", ai_response)

                        # Synthesize speech
                        audio = await synthesize_speech(ai_response)

                        await websocket.send_json({
                            "type": "ai_response",
                            "text": ai_response,
                            "audio": base64.b64encode(audio).decode() if audio else None
                        })

            elif msg_type == "end_interview":
                # Generate evaluation
                evaluation = await evaluate_interview(session)

                await websocket.send_json({
                    "type": "evaluation",
                    "data": evaluation
                })

            elif msg_type == "export":
                # Export interview data
                export_data = {
                    "problem": session.problem,
                    "seniority": session.seniority,
                    "transcript": session.transcript
                }
                await websocket.send_json({
                    "type": "export_data",
                    "data": export_data
                })

    except WebSocketDisconnect:
        pass
    finally:
        del sessions[websocket]


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
