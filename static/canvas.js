/**
 * tldraw Canvas Integration
 * Provides a whiteboard for system design diagrams
 */

export async function initCanvas() {
    const container = document.getElementById('tldraw-container');

    try {
        // Dynamically import tldraw
        const { Tldraw } = await import('https://unpkg.com/tldraw@2.4.0/dist/browser/tldraw.js');

        // Create React root and render tldraw
        const { createRoot } = await import('https://unpkg.com/react-dom@18/client');
        const React = await import('https://unpkg.com/react@18');

        const root = createRoot(container);
        root.render(React.createElement(Tldraw, {
            persistenceKey: 'system-design-interview',
            autoFocus: true,
        }));

        console.log('tldraw canvas initialized');
        return true;
    } catch (error) {
        console.error('Failed to initialize tldraw:', error);

        // Fallback: show a simple message
        container.innerHTML = `
            <div style="
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                height: 100%;
                color: var(--text-secondary);
                text-align: center;
                padding: 40px;
            ">
                <h2 style="margin-bottom: 16px; color: var(--text-primary);">Canvas</h2>
                <p style="margin-bottom: 12px;">Draw your system design diagrams here.</p>
                <p style="font-size: 13px; color: var(--text-muted);">
                    Note: tldraw requires a modern browser with ES modules support.
                    <br>If the canvas doesn't load, try using Chrome or Firefox.
                </p>
            </div>
        `;
        return false;
    }
}

// Alternative: Simple canvas fallback if tldraw fails
export function initSimpleCanvas() {
    const container = document.getElementById('tldraw-container');

    container.innerHTML = `
        <canvas id="simple-canvas" style="width: 100%; height: 100%;"></canvas>
    `;

    const canvas = document.getElementById('simple-canvas');
    const ctx = canvas.getContext('2d');

    // Set canvas size
    function resize() {
        canvas.width = container.clientWidth;
        canvas.height = container.clientHeight;
    }
    resize();
    window.addEventListener('resize', resize);

    // Simple drawing
    let isDrawing = false;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener('mousedown', (e) => {
        isDrawing = true;
        [lastX, lastY] = [e.offsetX, e.offsetY];
    });

    canvas.addEventListener('mousemove', (e) => {
        if (!isDrawing) return;
        ctx.beginPath();
        ctx.strokeStyle = '#58a6ff';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(e.offsetX, e.offsetY);
        ctx.stroke();
        [lastX, lastY] = [e.offsetX, e.offsetY];
    });

    canvas.addEventListener('mouseup', () => isDrawing = false);
    canvas.addEventListener('mouseout', () => isDrawing = false);

    console.log('Simple canvas fallback initialized');
}
