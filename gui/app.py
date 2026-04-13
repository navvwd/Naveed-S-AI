"""
Chatbot GUI - Flask Backend
Uses Pollinations AI for completely free, keyless AI responses.
"""

import os
import json
import time
import requests
import markdown
from flask import Flask, render_template, request, jsonify, Response, stream_with_context

app = Flask(__name__)

# ─── Conversation History (per-session, in-memory) ──────────────────────────────
conversations = {}

SYSTEM_PROMPT = (
    "You are Naveed, a friendly and knowledgeable AI assistant. "
    "You use clear, concise language. You can use markdown formatting "
    "in your responses including **bold**, *italic*, `code`, code blocks, "
    "lists, and headers. Keep responses helpful and engaging. "
    "If you don't know something, say so honestly."
)

# ─── Routes ─────────────────────────────────────────────────────────────────────
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/chat", methods=["POST"])
def chat():
    """Handle chat messages and return AI responses (non-streaming fallback)."""
    data = request.get_json()
    user_message = data.get("message", "").strip()
    session_id = data.get("session_id", "default")

    if not user_message:
        return jsonify({"error": "Empty message"}), 400

    # Get or create conversation history
    if session_id not in conversations:
        conversations[session_id] = [{"role": "system", "content": SYSTEM_PROMPT}]

    conversations[session_id].append({"role": "user", "content": user_message})

    try:
        response = requests.post(
            "https://text.pollinations.ai/",
            json={
                "messages": conversations[session_id],
                "model": "openai",
                "seed": int(time.time()),
            },
            headers={"Content-Type": "application/json"}
        )
        response.raise_for_status()
        ai_response = response.text

        # Update history
        conversations[session_id].append({"role": "assistant", "content": ai_response})

        # Convert markdown to HTML for rendering
        html_response = markdown.markdown(
            ai_response,
            extensions=["fenced_code", "codehilite", "tables", "nl2br"],
        )

        return jsonify({
            "response": ai_response,
            "html": html_response,
            "status": "success",
            "model": "pollinations-free",
        })

    except Exception as e:
        error_msg = str(e)
        print(f"Error: {error_msg}")
        return jsonify({
            "response": f"Sorry, I encountered an error: {error_msg}",
            "html": f"<p>Sorry, I encountered an error: {error_msg}</p>",
            "status": "error",
        }), 500


@app.route("/api/stream", methods=["POST"])
def stream():
    """Stream chat responses for a typewriter effect using free Pollinations API."""
    data = request.get_json()
    user_message = data.get("message", "").strip()
    session_id = data.get("session_id", "default")

    if not user_message:
        return jsonify({"error": "Empty message"}), 400

    if session_id not in conversations:
        conversations[session_id] = [{"role": "system", "content": SYSTEM_PROMPT}]

    conversations[session_id].append({"role": "user", "content": user_message})

    def generate():
        try:
            # Pollinations doesn't stream officially, so we simulate the typing effect 
            # while getting the fast response completely free.
            response = requests.post(
                "https://text.pollinations.ai/",
                json={
                    "messages": conversations[session_id],
                    "model": "openai",
                    "seed": int(time.time()),
                },
                headers={"Content-Type": "application/json"}
            )
            response.raise_for_status()
            full_text = response.text
            
            # Smooth simulated stream
            chunk_size = max(1, len(full_text) // 40)
            for i in range(0, len(full_text), chunk_size):
                chunk = full_text[i:i+chunk_size]
                yield f"data: {json.dumps({'chunk': chunk, 'done': False})}\n\n"
                time.sleep(0.04)

            conversations[session_id].append({"role": "assistant", "content": full_text})
            
            html_response = markdown.markdown(
                full_text,
                extensions=["fenced_code", "codehilite", "tables", "nl2br"],
            )
            yield f"data: {json.dumps({'chunk': '', 'done': True, 'html': html_response, 'full_text': full_text})}\n\n"

        except Exception as e:
            error_msg = str(e)
            yield f"data: {json.dumps({'chunk': error_msg, 'done': True, 'error': True})}\n\n"

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@app.route("/api/clear", methods=["POST"])
def clear():
    """Clear conversation history for a session."""
    data = request.get_json()
    session_id = data.get("session_id", "default")
    conversations.pop(session_id, None)
    return jsonify({"status": "cleared"})


@app.route("/api/status")
def status():
    """Return API status information."""
    return jsonify({
        "model": "pollinations-free",
        "api_connected": True,
    })


# ─── Main ────────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    app.run(host="0.0.0.0", debug=True, port=5000)
