import * as config from './config.js'; // For BACKEND_HTTP_URL
import * as ui from './ui.js'; // For button element

// --- Download Backend Logic ---

export async function handleBackendDownload() {
    /* @tweakable Filename for the downloaded backend zip */
    const zipFilename = "sonauto_backend_proxy_websocket.zip";
    /* @tweakable Polling interval used by backend (ms) - sync with config.js if possible, or define separately */
    const backendPollIntervalMs = 5000;
    /* @tweakable Max buffer size for WebSocket messages in backend (bytes) */
    const backendMaxBufferSize = 50 * 1024 * 1024; // 50MB

    if (typeof JSZip === 'undefined' || typeof saveAs === 'undefined') {
        console.error("JSZip or FileSaver not loaded. Cannot create zip file.");
        alert("Required libraries not found. Could not create backend zip.");
        return;
    }

    const zip = new JSZip();

    // --- app.py content (ensure it's up-to-date) ---
    const appPyContent = `
from flask import Flask, request as flask_request, jsonify
from flask_socketio import SocketIO, emit, join_room, leave_room, disconnect
from flask_cors import CORS
import requests
import os
import logging
import threading
import time
from engineio.payload import Payload
import copy # To copy payload for storage

# Increase payload size limit for Engine.IO (Socket.IO's transport layer)
Payload.max_decode_packets = 500 # Allow larger base64 uploads

app = Flask(__name__)
CORS(app) # Allow requests from frontend domain for HTTP (download button)
# Use environment variable for allowed origins or default to '*'
cors_origins = os.environ.get('CORS_ALLOWED_ORIGINS', '*')
socketio = SocketIO(app, cors_allowed_origins=cors_origins, async_mode='threading', max_http_buffer_size=${backendMaxBufferSize}) # Use config value

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')

# --- Configuration ---
SONAUTO_API_BASE = "https://api.sonauto.ai/v1"
# Read poll interval from environment or use default
STATUS_POLL_INTERVAL_SECONDS = float(os.environ.get('STATUS_POLL_INTERVAL_MS', ${backendPollIntervalMs})) / 1000.0

# Store active status polling threads: {client_sid: {task_id: thread_object}}
active_status_polls = {}
poll_lock = threading.Lock() # To safely modify the active_status_polls dict

# --- Helper Function for Sonauto API Calls ---
def call_sonauto_api(endpoint, method='POST', api_key=None, payload=None, task_id=None):
    """Makes a call to the Sonauto API."""
    if not api_key:
        return {"error": "API key missing"}, 401

    headers = {"Authorization": api_key} # Expecting 'Bearer <key>' from client
    url = f"{SONAUTO_API_BASE}{endpoint}"
    if task_id:
        url = f"{SONAUTO_API_BASE}/generations/{task_id}" # Status check URL

    try:
        logging.info(f"Calling Sonauto API: {method} {url}")
        if method == 'POST':
            headers["Content-Type"] = "application/json"
            # Avoid logging full payload, especially base64
            log_payload = copy.deepcopy(payload) if payload else {}
            if 'audio_base64' in log_payload: log_payload['audio_base64'] = f'<omitted {len(payload["audio_base64"]) // 1024}kB>'
            logging.debug(f"Payload: {log_payload}")
            response = requests.post(url, json=payload, headers=headers)
        elif method == 'GET':
            response = requests.get(url, headers=headers)
        else:
            return {"error": "Unsupported HTTP method"}, 405

        response.raise_for_status() # Raise HTTPError for bad responses (4xx or 5xx)
        return response.json(), response.status_code

    except requests.exceptions.RequestException as e:
        logging.error(f"Error calling Sonauto API ({url}): {e}")
        error_detail = "Error connecting to Sonauto API."
        status_code = 503 # Service Unavailable
        if e.response is not None:
            status_code = e.response.status_code
            try:
                error_detail = e.response.json().get('detail', error_detail)
            except ValueError: # If response is not JSON
                 error_detail = e.response.text if e.response.text else "Non-JSON error response"

            # Try to parse FastAPI validation errors specifically if detail is a list
            if isinstance(error_detail, list):
                try:
                    first_error = error_detail[0] if error_detail else {}
                    loc = first_error.get('loc', ['unknown'])
                    field = loc[1] if len(loc) > 1 else loc[0]
                    msg = first_error.get('msg', 'Validation error')
                    error_detail = f"Field '{field}': {msg}"
                except Exception as parse_err:
                    logging.warning(f"Could not parse FastAPI error detail list: {parse_err}")
                    error_detail = str(error_detail) # Fallback to string representation
            elif isinstance(error_detail, dict): # Handle simple dict errors too
                 error_detail = error_detail.get('error', str(error_detail))


        return {"error": "Sonauto API error", "detail": error_detail}, status_code

    except Exception as e:
        logging.exception(f"Unexpected error during Sonauto API call ({url}).")
        return {"error": "Internal server error"}, 500

# --- Status Polling Background Task ---
def poll_status_task(sid, api_key, task_id):
    """Polls Sonauto status for a task_id and emits updates to the client."""
    logging.info(f"[SID: {sid}] Starting status polling for task: {task_id}")
    last_status_text = None # Store only the status string for change detection
    consecutive_errors = 0
    max_errors = 5 # Stop polling after this many consecutive errors

    while True:
        # Check if this task should still be polled for this client
        with poll_lock:
            client_polls = active_status_polls.get(sid)
            current_thread = threading.current_thread()
            should_stop = getattr(current_thread, "should_stop", False)
            if not client_polls or task_id not in client_polls or should_stop:
                reason = "client disconnected or requested stop" if not should_stop else "thread marked to stop"
                logging.info(f"[SID: {sid}] Stopping polling for task {task_id} ({reason}).")
                break # Exit the loop if polling was cancelled

        # Perform the API call outside the lock
        try:
            status_data, status_code = call_sonauto_api(None, method='GET', api_key=api_key, task_id=task_id)
        except Exception as e:
             logging.exception(f"[SID: {sid}] Unexpected error during API call in polling thread for task {task_id}.")
             status_data = {"error": "Polling failed internally", "detail": str(e)}
             status_code = 500


        # Ensure status_data is a dictionary even on error
        if not isinstance(status_data, dict):
             status_data = {"error": "Invalid response format from API", "detail": str(status_data)}
             status_code = 500 # Internal server error essentially

        if status_code >= 400:
            logging.error(f"[SID: {sid}] Error fetching status for task {task_id}: {status_code} - {status_data.get('detail', status_data.get('error', 'Unknown error'))}")
            consecutive_errors += 1
            # Emit error to client
            socketio.emit('api_error', {
                'message': f"Failed to fetch status for task {task_id}",
                'detail': status_data.get('detail', status_data.get('error')),
                'requestType': 'status',
                'context': 'status_polling',
                'taskId': task_id
            }, to=sid)
            if consecutive_errors >= max_errors:
                logging.warning(f"[SID: {sid}] Stopping polling for task {task_id} due to {max_errors} consecutive errors.")
                break # Stop polling after too many errors
            # Exponential backoff (simple version)
            time.sleep(min(STATUS_POLL_INTERVAL_SECONDS * (2 ** consecutive_errors), 60)) # Max 60 sec delay
            continue # Try again after delay

        # Reset error count on success
        consecutive_errors = 0

        current_status_text = status_data.get('status')
        # Add timestamp to status data if missing (useful for frontend history)
        if 'timestamp' not in status_data:
             status_data['timestamp'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())

        logging.info(f"[SID: {sid}] Status for task {task_id}: {current_status_text}")

        # Emit update always to ensure frontend gets latest full data
        socketio.emit('status_update', {
            'taskId': task_id,
            'statusData': status_data # Send the full dictionary
        }, to=sid)
        last_status_text = current_status_text

        # Stop polling if task is finished (SUCCESS or FAILURE)
        if current_status_text in ['SUCCESS', 'FAILURE']:
            logging.info(f"[SID: {sid}] Task {task_id} reached final state: {current_status_text}. Stopping polling.")
            break

        # Wait before next poll
        time.sleep(STATUS_POLL_INTERVAL_SECONDS)

    # Clean up after loop finishes or breaks (runs regardless of break reason)
    stop_polling_for_task(sid, task_id)
    logging.info(f"[SID: {sid}] Polling thread finished for task: {task_id}")


def stop_polling_for_task(sid, task_id):
    """Safely remove a task from the polling dictionary and signal thread."""
    with poll_lock:
        if sid in active_status_polls and task_id in active_status_polls.get(sid, {}):
            thread_to_stop = active_status_polls[sid].pop(task_id, None)
            if not active_status_polls[sid]: # Remove SID entry if no more tasks
                del active_status_polls[sid]
            logging.info(f"[SID: {sid}] Removed task {task_id} from active polls.")
            # Signal the thread to stop if it hasn't already exited
            if thread_to_stop and thread_to_stop.is_alive():
                setattr(thread_to_stop, "should_stop", True)


def stop_all_polling_for_client(sid):
    """Stop all polling threads for a disconnecting client."""
    with poll_lock:
        if sid in active_status_polls:
            task_ids = list(active_status_polls[sid].keys())
            logging.info(f"[SID: {sid}] Stopping all ({len(task_ids)}) polling threads for disconnecting client.")
            for task_id in task_ids:
                thread_to_stop = active_status_polls[sid].pop(task_id, None)
                if thread_to_stop and thread_to_stop.is_alive():
                    setattr(thread_to_stop, "should_stop", True) # Signal thread to stop
            # Ensure the client entry is removed even if tasks were already stopped
            if sid in active_status_polls:
                 del active_status_polls[sid]


# --- SocketIO Event Handlers ---

@socketio.on('connect')
def handle_connect():
    sid = flask_request.sid
    logging.info(f"Client connected: {sid}")
    # emit('message', {'data': 'Connected to backend proxy!', 'sid': sid}) # Optional: Send confirmation

@socketio.on('disconnect')
def handle_disconnect():
    sid = flask_request.sid
    logging.info(f"Client disconnected: {sid}")
    # Stop any status polling threads associated with this client
    stop_all_polling_for_client(sid)

@socketio.on('submit_task')
def handle_submit_task(data):
    """Handles generate, extend, and inpaint requests."""
    sid = flask_request.sid
    task_type = data.get('type', 'unknown')
    logging.info(f"[SID: {sid}] Received 'submit_task' event. Type: {task_type}")

    api_key_raw = data.get('apiKey')
    payload = data.get('payload')
    original_payload_for_storage = data.get('originalPayloadForStorage', {}) # Use the pre-processed payload

    if not api_key_raw or not payload or task_type == 'unknown':
        logging.warning(f"[SID: {sid}] Invalid 'submit_task' data received.")
        emit('api_error', {'message': 'Invalid request data.', 'requestType': task_type}, to=sid)
        return

    # Add Bearer prefix if missing
    api_key = api_key_raw if api_key_raw.startswith('Bearer ') else f'Bearer {api_key_raw}'

    # Determine Sonauto endpoint
    endpoint_map = { 'generate': '/generations', 'extend': '/generations/extend', 'inpaint': '/generations/inpaint' }
    endpoint = endpoint_map.get(task_type)

    if not endpoint:
        logging.warning(f"[SID: {sid}] Unknown task type: {task_type}")
        emit('api_error', {'message': f"Unknown task type: {task_type}", 'requestType': task_type}, to=sid)
        return

    response_data, status_code = call_sonauto_api(endpoint, method='POST', api_key=api_key, payload=payload)

    # Send response back to the specific client
    if status_code < 400:
        task_id = response_data.get('task_id')
        logging.info(f"[SID: {sid}] Task submission successful for type {task_type}. Task ID: {task_id}")
        emit('task_response', {
            'requestType': task_type,
            'response': response_data,
            'originalPayload': original_payload_for_storage # Send back the storable payload
        }, to=sid)
        # Automatically start status polling if task_id received and feature enabled (via frontend)
        # Frontend will now explicitly request status updates via 'get_status' if AUTO_SUBSCRIBE_STATUS is true
        // if task_id:
            // handle_get_status({'apiKey': api_key, 'taskId': task_id}, sid_override=sid) # Pass key with Bearer
    else:
        logging.error(f"[SID: {sid}] Task submission failed for type {task_type}. Status: {status_code}, Response: {response_data}")
        emit('api_error', {
            'message': f"API call failed for {task_type}",
            'detail': response_data.get('detail', response_data.get('error', 'Unknown error')),
            'statusCode': status_code,
            'requestType': task_type
        }, to=sid)


@socketio.on('get_status')
def handle_get_status(data, sid_override=None):
    """Handles status check requests and starts polling."""
    sid = sid_override or flask_request.sid # Use override if called internally (not currently used)
    task_id = data.get('taskId')
    api_key_raw = data.get('apiKey')

    logging.info(f"[SID: {sid}] Received 'get_status' request for task: {task_id}")

    if not api_key_raw or not task_id:
        logging.warning(f"[SID: {sid}] Invalid 'get_status' data received.")
        emit('api_error', {'message': 'Invalid status request data (missing key or task ID).', 'requestType': 'status'}, to=sid)
        return

    # Add Bearer prefix if missing
    api_key = api_key_raw if api_key_raw.startswith('Bearer ') else f'Bearer {api_key_raw}'

    # Check if polling is already active for this task/client
    with poll_lock:
        if sid in active_status_polls and task_id in active_status_polls.get(sid, {}):
            # If thread exists and is alive, do nothing
            thread = active_status_polls[sid][task_id]
            if thread and thread.is_alive():
                 logging.info(f"[SID: {sid}] Polling already active and alive for task {task_id}. No action needed.")
                 # Maybe emit current known status immediately?
                 # For now, let the running thread handle updates.
                 return
            else:
                 # Thread exists but is dead, clean it up before starting new one
                 logging.warning(f"[SID: {sid}] Found dead polling thread for task {task_id}. Cleaning up.")
                 stop_polling_for_task(sid, task_id) # Remove the dead thread entry


    // Start a new polling thread
    logging.info(f"[SID: {sid}] Initiating new polling thread for task: {task_id}")
    poll_thread = threading.Thread(target=poll_status_task, args=(sid, api_key, task_id), daemon=True)

    // Store the thread object before starting
    with poll_lock:
        if sid not in active_status_polls:
            active_status_polls[sid] = {}
        active_status_polls[sid][task_id] = poll_thread

    try:
        poll_thread.start()
        logging.info(f"[SID: {sid}] Polling thread started successfully for task: {task_id}")
    except RuntimeError as e:
         logging.error(f"[SID: {sid}] Failed to start polling thread for task {task_id}: {e}")
         // Clean up the entry if thread failed to start
         stop_polling_for_task(sid, task_id)
         emit('api_error', {'message': f'Failed to start status polling thread for task {task_id}.', 'requestType': 'status', 'taskId': task_id}, to=sid)

// --- Simple HTTP Route for Health Check / Info ---
@app.route('/')
def index():
    active_polls_details = {}
    with poll_lock:
         // Create a safe copy for iteration
        polls_copy = copy.deepcopy(active_status_polls)
        for sid, tasks in polls_copy.items():
             active_polls_details[sid] = list(tasks.keys()) # Just list task IDs

    return jsonify({
        "message": "Sonauto Backend Proxy Running (WebSocket Ready)",
        "status_polling_interval_seconds": STATUS_POLL_INTERVAL_SECONDS,
        "active_clients": len(active_polls_details),
        "active_polls_total": sum(len(tasks) for tasks in active_polls_details.values()),
        "active_polls_details": active_polls_details
    })

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    host = os.environ.get('HOST', '0.0.0.0')
    debug_mode = os.environ.get('FLASK_DEBUG', 'False').lower() in ['true', '1']
    logging.info(f"Starting Flask-SocketIO server on host {host}, port {port} (Debug: {debug_mode})")
    // Use socketio.run to handle both HTTP and WebSocket traffic
    // Disable reloader in production/non-debug mode to avoid issues with threading
    socketio.run(app, host=host, port=port, debug=debug_mode, use_reloader=debug_mode, log_output=True)

`;
    zip.file("app.py", appPyContent);

    // --- requirements.txt ---
    const requirementsContent = `
Flask>=2.0,<3.0
requests>=2.25,<3.0
Flask-Cors>=3.0,<4.0
Flask-SocketIO>=5.0,<6.0 # Specify compatible range
python-engineio>=4.0,<5.0 # Required by Flask-SocketIO
python-socketio>=5.0,<6.0 # Required by Flask-SocketIO
Werkzeug>=2.0,<3.0 # Often needed with specific Flask/SocketIO versions
`;
    zip.file("requirements.txt", requirementsContent);

    // --- README.md ---
    const readmeContent = `
# Sonauto API Backend Proxy (WebSocket Enabled)

This Python Flask server acts as a proxy between the frontend UI and the official Sonauto API (\`https://api.sonauto.ai\`), using WebSockets for real-time communication.

## Features

*   Proxies Generate, Extend, and Inpaint requests to Sonauto.
*   Uses WebSockets (Flask-SocketIO) for communication with the frontend.
*   Handles API key authentication passed from the frontend via WebSocket messages.
*   Receives Task IDs from Sonauto and (upon request from the client) starts polling the Sonauto status endpoint in the background using separate threads per task.
*   Pushes status updates back to the specific frontend client via WebSockets in real-time.
*   Handles Base64 audio uploads for Extend/Inpaint via WebSocket messages (configurable max size).
*   Includes a simple HTTP endpoint \`/\` for health checks and active poll info.
*   Provides a downloadable \`.zip\` package containing this code.

## Setup

1.  **Ensure Python is installed:** Python 3.7+ recommended.
2.  **Create & Activate Virtual Environment (Recommended):**
    \`\`\`bash
    # On macOS/Linux
    python3 -m venv venv
    source venv/bin/activate

    # On Windows
    python -m venv venv
    .\\venv\\Scripts\\activate
    \`\`\`
3.  **Install Dependencies:**
    \`\`\`bash
    pip install -r requirements.txt
    \`\`\`

## Running the Server

\`\`\`bash
python app.py
\`\`\`

By default, the server runs on \`http://0.0.0.0:5000\`. It listens on \`0.0.0.0\` to be accessible from other devices on your local network. It handles both standard HTTP requests (like \`/\`) and WebSocket connections.

**Environment Variables (Optional):**

*   \`PORT\`: Set the port number (default: 5000).
*   \`HOST\`: Set the host address (default: 0.0.0.0).
*   \`FLASK_DEBUG\`: Set to \`True\` or \`1\` to enable Flask debug mode (enables auto-reloader).
*   \`STATUS_POLL_INTERVAL_MS\`: Polling interval in milliseconds (default: ${backendPollIntervalMs}).
*   \`CORS_ALLOWED_ORIGINS\`: Comma-separated list of allowed origins for WebSocket connections (default: \`*\`).

## Frontend Configuration

1.  Serve the frontend files (\`index.html\`, \`style.css\`, \`*.js\`) using a simple HTTP server or by opening \`index.html\` directly (might have CORS issues depending on browser).
2.  In the frontend's \`config.js\`, ensure \`WEBSOCKET_URL\` points to your running backend (e.g., \`ws://127.0.0.1:5000\` or \`ws://<your-backend-ip>:5000\`).
3.  Open the frontend \`index.html\` in your browser, enter your Sonauto API key.
4.  Use the forms to make requests. Check backend server logs and browser console for status.

## Security Note

This proxy requires the Sonauto API key ('Bearer <key>') to be sent from the frontend with each request. For production systems, consider more robust API key management strategies where the key doesn't reside in or isn't directly handled by the client-side JavaScript.
`;
    zip.file("README.md", readmeContent);

    // --- Generate and Download ---
    const button = ui.elements.downloadBackendButton;
    const originalText = button.textContent;
    try {
        button.textContent = "Generating Zip...";
        button.disabled = true;
        const content = await zip.generateAsync({ type: "blob" });
        saveAs(content, zipFilename);
    } catch (error) {
        console.error("Error generating zip file:", error);
        alert("Failed to generate backend zip file.");
    } finally {
        button.textContent = originalText;
        button.disabled = false;
    }
}