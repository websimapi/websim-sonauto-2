// Remove the invalid line
/* @tweakable Maximum number of items to display in the gallery initially */
const MAX_GALLERY_ITEMS = 20;

import * as CONFIG from './config.js';
import { io } from "socket.io-client";

// Initialize WebsimSocket
const room = new WebsimSocket();

let socket; // WebSocket connection instance
let currentTaskId = null; // Track the currently subscribed task ID

// Function to connect WebSocket
function connectWebSocket() {
    if (socket && socket.connected) {
        console.log('WebSocket already connected.');
        return;
    }
    if (socket) {
        socket.disconnect(); // Disconnect previous if exists
    }

    console.log(`Attempting to connect WebSocket to: ${CONFIG.WEBSOCKET_URL}`);
    socket = io(CONFIG.WEBSOCKET_URL, {
        transports: ['websocket'], // Force WebSocket transport
        reconnectionAttempts: 5,
        timeout: 10000,
    });

    socket.on('connect', () => {
        console.log('WebSocket connected successfully:', socket.id);
        // Optionally: Indicate connection status in UI
        // document.getElementById('connection-status').textContent = 'Connected';
        // document.getElementById('connection-status').style.color = 'green';

        // Re-subscribe if there was a task ID being tracked
        if (currentTaskId) {
            console.log(`Re-subscribing to task ${currentTaskId} after reconnection.`);
            socket.emit('subscribe_status', { task_id: currentTaskId });
        }
    });

    socket.on('disconnect', (reason) => {
        console.warn('WebSocket disconnected:', reason);
        // Optionally: Indicate disconnection status in UI
        // document.getElementById('connection-status').textContent = 'Disconnected';
        // document.getElementById('connection-status').style.color = 'red';
        if (reason === 'io server disconnect') {
            // The server explicitly disconnected the socket, probably intentional
            socket.connect(); // Attempt to reconnect manually if needed
        }
        // else the socket will automatically try to reconnect for other reasons
    });

    socket.on('connect_error', (error) => {
        console.error('WebSocket connection error:', error);
        // Optionally: Update UI to show connection error
        // document.getElementById('connection-status').textContent = 'Connection Error';
        // document.getElementById('connection-status').style.color = 'orange';
        updateResponseOutput('status-response', { error: `WebSocket connection error: ${error.message}` });
    });

    socket.on('error', (error) => {
        console.error('WebSocket error:', error);
        updateResponseOutput('status-response', { error: `WebSocket error: ${error.message}` });
    });

    // Listen for status updates from the backend
    socket.on('status_update', (data) => {
        console.log('Received status update:', data);
        if (data.task_id === currentTaskId) {
            handleStatusUpdate(data);
            // If successful, save to database and refresh gallery
            if (data.status === 'SUCCESS' && data.song_urls && data.song_urls.length > 0) {
                saveSongToDatabase(data.original_request, data.song_urls, data.task_id);
            }
        } else {
            console.log(`Ignoring status update for task ${data.task_id} (currently tracking ${currentTaskId})`);
        }
    });

     // Listen for initial response containing the task ID
    socket.on('generation_response', (data) => {
        console.log('Received generation response:', data);
        if (data.error) {
             console.error("Generation failed:", data.error);
             updateResponseOutput(data.form_id + '-response', data); // Show error in the specific form's response area
             alert(`Error starting generation: ${data.error}`);
        } else if (data.task_id) {
            updateResponseOutput(data.form_id + '-response', { task_id: data.task_id, message: "Task started..." });
            // Automatically subscribe to updates for this new task
            subscribeToTaskStatus(data.task_id);
            document.getElementById('status-task-id').value = data.task_id; // Update status input field
            // Clear the specific form's response area after a delay, status will show below
            setTimeout(() => {
                updateResponseOutput(data.form_id + '-response', {});
            }, 3000);
        }
    });
}


// Function to update response areas
function updateResponseOutput(elementId, data) {
    const outputElement = document.getElementById(elementId);
    if (outputElement) {
        const codeElement = outputElement.querySelector('pre code');
        if (codeElement) {
            codeElement.textContent = JSON.stringify(data, null, 2);
        } else {
            console.warn(`Could not find 'pre code' element within #${elementId}`);
            outputElement.textContent = JSON.stringify(data, null, 2); // Fallback
        }
    } else {
        console.warn(`Element with ID ${elementId} not found.`);
    }
}

// Function to handle status updates received via WebSocket
function handleStatusUpdate(data) {
    // Update the main status response area
    updateResponseOutput('status-response', data);

    // Add status to history log
    const statusUpdatesDiv = document.getElementById('status-updates');
    const statusElement = document.createElement('p');
    const timestamp = new Date().toLocaleTimeString();
    statusElement.className = `status-${data.status || 'UNKNOWN'}`; // Add class for styling
    statusElement.textContent = `[${timestamp}] Status: ${data.status || 'UNKNOWN'} ${data.message ? '- ' + data.message : ''}`;
    // Prepend to show latest status first
    if (statusUpdatesDiv.firstChild) {
        statusUpdatesDiv.insertBefore(statusElement, statusUpdatesDiv.firstChild);
    } else {
        statusUpdatesDiv.appendChild(statusElement);
    }


    // Handle success - display links/player
    const songLinksDiv = document.getElementById('song-links');
    if (data.status === 'SUCCESS') {
        songLinksDiv.innerHTML = ''; // Clear previous links/players
        if (data.song_urls && data.song_urls.length > 0) {
             data.song_urls.forEach((url, index) => {
                const link = document.createElement('a');
                link.href = url;
                link.textContent = `Download Song ${index + 1}`;
                link.target = '_blank'; // Open in new tab
                link.download = `sonauto_song_${currentTaskId}_${index + 1}.${url.split('.').pop() || 'ogg'}`; // Suggest filename

                const audio = document.createElement('audio');
                audio.controls = true;
                audio.src = url;

                const container = document.createElement('div');
                container.appendChild(link);
                container.appendChild(audio);
                songLinksDiv.appendChild(container);
            });
        } else {
            songLinksDiv.textContent = 'Success status received, but no song URLs provided.';
        }
    } else if (data.status === 'FAILURE') {
         songLinksDiv.innerHTML = `<p style="color: red;">Generation failed: ${data.message || 'Unknown error'}</p>`;
    }
}

// Function to clear status history and links
function clearStatusDisplay() {
    document.getElementById('status-updates').innerHTML = '';
    document.getElementById('song-links').innerHTML = '';
    updateResponseOutput('status-response', {});
}

// Function to get API key
function getApiKey() {
    const apiKey = document.getElementById('api-key').value;
    if (!apiKey) {
        alert('Please enter your API Key in the Authentication section.');
        return null;
    }
    return apiKey;
}

// Helper to read file as Base64
function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]); // Get base64 part
        reader.onerror = error => reject(error);
        reader.readAsDataURL(file);
    });
}

// Helper function to safely parse JSON numbers
function parseNumber(value, defaultValue = null) {
    if (value === null || value === undefined || value === '') return defaultValue;
    const num = Number(value);
    return isNaN(num) ? defaultValue : num;
}

// Function to handle form submissions via WebSocket
async function handleFormSubmit(event, endpoint) {
    event.preventDefault();
    if (!socket || !socket.connected) {
        alert('WebSocket is not connected. Please wait or check the console.');
        connectWebSocket(); // Attempt to reconnect
        return;
    }

    const apiKey = getApiKey();
    if (!apiKey) return;

    const form = event.target;
    const formId = form.id.split('-')[0]; // e.g., 'generate', 'extend', 'inpaint'
    const responseElementId = `${formId}-response`;
    updateResponseOutput(responseElementId, { status: "Sending request..." });
    clearStatusDisplay(); // Clear previous status info

    const payload = {
        // Common fields
        tags: form.elements[`${formId}-tags`]?.value.split(',').map(t => t.trim()).filter(t => t) || undefined,
        lyrics: form.elements[`${formId}-lyrics`]?.value || undefined,
        prompt: form.elements[`${formId}-prompt`]?.value || undefined,
        instrumental: form.elements[`${formId}-instrumental`]?.checked || false,
        prompt_strength: parseNumber(form.elements[`${formId}-prompt-strength`]?.value, CONFIG.DEFAULT_PROMPT_STRENGTH),
        seed: parseNumber(form.elements[`${formId}-seed`]?.value),
        webhook_url: form.elements[`${formId}-webhook-url`]?.value || undefined,
        num_songs: parseNumber(form.elements[`${formId}-num-songs`]?.value, CONFIG.DEFAULT_NUM_SONGS),
        output_format: form.elements[`${formId}-output-format`]?.value || CONFIG.DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseNumber(form.elements[`${formId}-output-bit-rate`]?.value),
    };

    // Clean up undefined optional fields
    Object.keys(payload).forEach(key => payload[key] === undefined && delete payload[key]);


    try {
        // Endpoint specific fields
        if (endpoint === 'extend' || endpoint === 'inpaint') {
             const audioSource = form.elements[`${formId}-audio-source`].value;
             const audioFile = form.elements[`${formId}-audio-file`].files[0];
             const audioUrl = form.elements[`${formId}-audio-url`].value;

             if (audioSource === 'upload' && audioFile) {
                 // Upload via websim first to get a URL
                 try {
                     updateResponseOutput(responseElementId, { status: "Uploading audio file..." });
                     const uploadedUrl = await websim.upload(audioFile);
                     console.log("Uploaded audio URL:", uploadedUrl);
                     payload.audio_url = uploadedUrl; // Use the uploaded URL
                      updateResponseOutput(responseElementId, { status: `Audio uploaded: ${uploadedUrl}. Sending request...` });
                 } catch (uploadError) {
                     console.error('Error uploading file:', uploadError);
                     updateResponseOutput(responseElementId, { error: `Failed to upload audio: ${uploadError.message}` });
                     alert(`Error uploading audio file: ${uploadError.message}`);
                     return; // Stop if upload failed
                 }
             } else if (audioSource === 'url' && audioUrl) {
                 payload.audio_url = audioUrl;
             } else if (audioSource === 'upload' && !audioFile) {
                 alert('Please select an audio file to upload.');
                 updateResponseOutput(responseElementId, { error: "No audio file selected for upload." });
                 return;
             } else if (audioSource === 'url' && !audioUrl) {
                  alert('Please enter an audio URL.');
                  updateResponseOutput(responseElementId, { error: "No audio URL provided." });
                  return;
             }

            if (endpoint === 'extend') {
                payload.side = form.elements['extend-side'].value;
                payload.extend_duration = parseNumber(form.elements['extend-duration'].value);
                payload.crop_duration = parseNumber(form.elements['extend-crop-duration'].value, 0.0);
            }

            if (endpoint === 'inpaint') {
                const start = parseNumber(form.elements['inpaint-sections-start'].value);
                const end = parseNumber(form.elements['inpaint-sections-end'].value);
                 if (start === null || end === null || start >= end) {
                    alert('Please provide valid start and end times for inpainting, with start < end.');
                    updateResponseOutput(responseElementId, { error: "Invalid inpainting section times." });
                    return;
                }
                payload.sections = [[start, end]]; // API expects [[start, end]]
                payload.selection_crop = form.elements['inpaint-selection-crop'].checked;
                if (!payload.lyrics) { // Lyrics are required for inpaint
                     alert('Lyrics are required for inpainting.');
                     updateResponseOutput(responseElementId, { error: "Lyrics are required for inpainting." });
                     return;
                }
            }
        }

        // Send request via WebSocket
        console.log(`Sending '${endpoint}' request via WebSocket:`, payload);
        socket.emit(endpoint, { api_key: apiKey, payload: payload, form_id: formId });

    } catch (error) {
        console.error(`Error preparing ${endpoint} request:`, error);
        updateResponseOutput(responseElementId, { error: `Client-side error: ${error.message}` });
        alert(`An error occurred: ${error.message}`);
    }
}

// Function to handle status subscription form
function handleStatusSubscription(event) {
    event.preventDefault();
    if (!socket || !socket.connected) {
        alert('WebSocket is not connected. Please wait or check the console.');
        connectWebSocket(); // Attempt connection
        return;
    }
    const taskId = document.getElementById('status-task-id').value;
    if (!taskId) {
        alert('Please enter a Task ID.');
        return;
    }
    subscribeToTaskStatus(taskId);
}

// Function to subscribe to status updates for a specific task ID
function subscribeToTaskStatus(taskId) {
    if (!socket || !socket.connected) {
        console.warn('Cannot subscribe, WebSocket not connected.');
        alert('WebSocket not connected. Cannot subscribe to status updates.');
        return;
    }
    if (currentTaskId && currentTaskId !== taskId) {
        // Unsubscribe from the previous task if necessary (optional, backend might handle this)
        // socket.emit('unsubscribe_status', { task_id: currentTaskId });
        console.log(`Switched subscription from ${currentTaskId} to ${taskId}`);
    }
    if (currentTaskId !== taskId) {
        clearStatusDisplay(); // Clear display when subscribing to a new task
        currentTaskId = taskId; // Update the currently tracked task ID
        console.log(`Subscribing to status updates for Task ID: ${taskId}`);
        socket.emit('subscribe_status', { task_id: taskId });
        updateResponseOutput('status-response', { message: `Subscribed to updates for task ${taskId}` });
    } else {
         console.log(`Already subscribed to task ${taskId}`);
         updateResponseOutput('status-response', { message: `Already subscribed to updates for task ${taskId}` });
    }
}

// Function to save song data to the database
async function saveSongToDatabase(requestPayload, songUrls, taskId) {
    console.log("Attempting to save song to database:", { taskId, songUrls });
    try {
        const recordData = {
            task_id: taskId,
            request_details: { // Store relevant request details
                prompt: requestPayload?.prompt,
                tags: requestPayload?.tags,
                instrumental: requestPayload?.instrumental,
                type: requestPayload?.audio_url ? (requestPayload?.sections ? 'inpaint' : 'extend') : 'generate' // Determine type
            },
            song_urls: songUrls,
            // username and created_at are added automatically
        };
        const createdRecord = await room.collection(CONFIG.DB_COLLECTION_NAME).create(recordData);
        console.log("Song saved to database:", createdRecord);
        // Gallery will update automatically via subscription
    } catch (error) {
        console.error("Error saving song to database:", error);
        // Optionally notify user of DB save error, but the song is still generated
    }
}

// Function to render the gallery
function renderGallery(songs) {
    const galleryContainer = document.getElementById('gallery-container');
    if (!galleryContainer) return;

    galleryContainer.innerHTML = ''; // Clear previous content

    if (!songs || songs.length === 0) {
        galleryContainer.innerHTML = '<p>No generated songs found yet. Generate one above!</p>';
        return;
    }

    // Sort songs newest first (getList already does this)
    // Limit the number of items displayed
    const itemsToDisplay = songs.slice(0, MAX_GALLERY_ITEMS);


    itemsToDisplay.forEach(song => {
        const item = document.createElement('div');
        item.className = 'gallery-item';

        // User Info
        const userInfo = document.createElement('div');
        userInfo.className = 'user-info';
        const avatar = document.createElement('img');
        avatar.src = `https://images.websim.ai/avatar/${song.username}`;
        avatar.alt = `${song.username}'s avatar`;
        avatar.className = 'avatar';
        const usernameSpan = document.createElement('span');
        usernameSpan.textContent = song.username;
        const timestampSpan = document.createElement('span');
        timestampSpan.className = 'timestamp';
        timestampSpan.textContent = new Date(song.created_at).toLocaleString();

        userInfo.appendChild(avatar);
        userInfo.appendChild(usernameSpan);
        userInfo.appendChild(timestampSpan); // Add timestamp

        // Request Details (simplified)
        const details = document.createElement('p');
        details.style.fontSize = '0.9em';
        details.style.color = '#444';
        details.style.marginBottom = '10px';
        const reqType = song.request_details?.type || 'generate';
        let detailText = `Type: ${reqType}`;
        if (song.request_details?.prompt) {
            detailText += `, Prompt: "${song.request_details.prompt}"`;
        } else if (song.request_details?.tags) {
             detailText += `, Tags: ${song.request_details.tags.join(', ')}`;
        }
         if (song.request_details?.instrumental) {
            detailText += ` (Instrumental)`;
        }
        details.textContent = detailText;


        // Audio Players
        const audioWrapper = document.createElement('div');
        audioWrapper.className = 'audio-wrapper';

        if (song.song_urls && song.song_urls.length > 0) {
            song.song_urls.forEach((url, index) => {
                 const playerContainer = document.createElement('div');
                 playerContainer.className = 'audio-player-container';

                 const audioTitle = document.createElement('div');
                 audioTitle.className = 'audio-title';
                 audioTitle.textContent = song.song_urls.length > 1 ? `Song ${index + 1}` : 'Generated Song';

                 const audio = document.createElement('audio');
                 audio.controls = true;
                 audio.src = url;
                 audio.preload = "metadata"; // Only load metadata initially

                 playerContainer.appendChild(audioTitle);
                 playerContainer.appendChild(audio);
                 audioWrapper.appendChild(playerContainer);
            });
        } else {
            audioWrapper.textContent = 'No audio URLs available for this entry.';
        }

        item.appendChild(userInfo);
        item.appendChild(details);
        item.appendChild(audioWrapper);
        galleryContainer.appendChild(item);
    });
     if (songs.length > MAX_GALLERY_ITEMS) {
        const notice = document.createElement('p');
        notice.textContent = `Showing the latest ${MAX_GALLERY_ITEMS} songs.`;
        notice.style.textAlign = 'center';
        notice.style.marginTop = '15px';
        galleryContainer.appendChild(notice);
    }
}

// Function to handle tab switching
function handleTabSwitch(event) {
    if (!event.target.classList.contains('tab-button')) return;

    // Deactivate all tabs and content
    document.querySelectorAll('.tab-button').forEach(button => button.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

    // Activate clicked tab and corresponding content
    event.target.classList.add('active');
    const targetId = event.target.getAttribute('data-target');
    document.getElementById(targetId).classList.add('active');
}

// Function to handle audio source selection change (for extend/inpaint)
function handleAudioSourceChange(event) {
    const formIdPrefix = event.target.id.split('-')[0]; // 'extend' or 'inpaint'
    const selectedValue = event.target.value;
    const urlGroup = document.getElementById(`${formIdPrefix}-audio-url-group`);
    const uploadGroup = document.getElementById(`${formIdPrefix}-audio-upload-group`);

    if (selectedValue === 'url') {
        urlGroup.style.display = 'block';
        uploadGroup.style.display = 'none';
    } else { // 'upload'
        urlGroup.style.display = 'none';
        uploadGroup.style.display = 'block';
    }
}
// Function to enable/disable bitrate select based on format
function handleFormatChange(event) {
    const formIdPrefix = event.target.id.split('-')[0]; // 'generate', 'extend', 'inpaint'
    const format = event.target.value;
    const bitrateSelect = document.getElementById(`${formIdPrefix}-output-bit-rate`);
    if (format === 'mp3' || format === 'm4a') {
        bitrateSelect.disabled = false;
    } else {
        bitrateSelect.disabled = true;
        bitrateSelect.value = ''; // Reset bitrate selection
    }
}

// Function to download the backend zip
async function downloadBackendZip() {
    const button = document.getElementById('download-backend-button');
    button.textContent = 'Zipping...';
    button.disabled = true;

    try {
        const zip = new JSZip();

        // Add app.py
        const appPyContent = `
import os
import json
import asyncio
import websockets
import requests
import base64
import logging
from dotenv import load_dotenv

# --- Configuration ---
load_dotenv() # Load environment variables from .env file

PORT = int(os.getenv('PORT', 5000))
HOST = os.getenv('HOST', '0.0.0.0') # Listen on all interfaces by default
SONAUTO_API_URL_BASE = "https://api.sonauto.ai/v1/generations"
STATUS_POLL_INTERVAL = ${CONFIG.STATUS_POLL_INTERVAL / 1000} # Use interval from JS config (converted to seconds)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# Store active client connections and their subscribed task IDs
clients = {} # {websocket: task_id or None}

# --- Helper Functions ---

async def send_to_client(websocket, message_type, data):
    """Safely send a JSON message to a specific client."""
    if websocket in clients and websocket.open:
        try:
            await websocket.send(json.dumps({"type": message_type, **data}))
        except websockets.exceptions.ConnectionClosed:
            logger.warning(f"Attempted to send to closed socket {websocket.remote_address}. Removing client.")
            clients.pop(websocket, None)
        except Exception as e:
            logger.error(f"Error sending message to {websocket.remote_address}: {e}")
        except Exception as e:
            logger.exception(f"Unexpected error sending message to {websocket.remote_address}: {e}")

async def poll_status(websocket, task_id, api_key, original_request_data):
    """Poll Sonauto API for task status and send updates to the client."""
    last_status = None
    final_statuses = {"SUCCESS", "FAILURE"}
    poll_url = f"{SONAUTO_API_URL_BASE}/{task_id}"
    headers = {"Authorization": f"Bearer {api_key}"}

    logger.info(f"[{task_id}] Starting status polling for {websocket.remote_address}")

    while True:
        if websocket not in clients or clients[websocket] != task_id:
             logger.info(f"[{task_id}] Stopping polling because client disconnected or subscribed to a different task.")
             break # Stop polling if client disconnected or changed subscription

        try:
            async with asyncio.timeout(15): # Timeout for the request itself
                response = await asyncio.to_thread(requests.get, poll_url, headers=headers)
                response.raise_for_status() # Raise HTTPError for bad responses (4xx or 5xx)
                data = response.json()
                current_status = data.get("status")
                message = data.get("message", "") # Include message if available
                song_urls = data.get("song_paths") # Use song_paths key

                logger.debug(f"[{task_id}] Poll response: Status={current_status}, Message={message}")


                # Send update only if status changed or it's a final status
                # Always send SUCCESS/FAILURE to ensure client gets final result + URLs
                if current_status != last_status or current_status in final_statuses:
                    logger.info(f"[{task_id}] Status changed to {current_status}. Sending update to {websocket.remote_address}")
                    update_data = {
                        "task_id": task_id,
                        "status": current_status,
                        "message": message,
                        "original_request": original_request_data, # Include original request for DB saving
                        "song_urls": song_urls # Use correct key name
                    }
                    await send_to_client(websocket, "status_update", update_data)
                    last_status = current_status

                    if current_status in final_statuses:
                        logger.info(f"[{task_id}] Reached final status: {current_status}. Stopping polling.")
                        # Keep client subscribed but stop polling this task_id for them
                        if websocket in clients and clients[websocket] == task_id:
                             pass # Let the client decide if they want to unsubscribe or start a new task
                        break # Exit the polling loop

        except asyncio.TimeoutError:
             logger.warning(f"[{task_id}] Timeout polling status for task.")
        except requests.exceptions.RequestException as e:
            logger.error(f"[{task_id}] Error polling status: {e}")
            # Maybe send an error update to the client?
            await send_to_client(websocket, "status_update", {
                "task_id": task_id,
                "status": "POLL_ERROR",
                "message": f"Error polling status: {e}",
                "original_request": original_request_data,
                 "song_urls": None
            })
            # Decide whether to break or retry after error
            await asyncio.sleep(STATUS_POLL_INTERVAL * 2) # Longer wait after error
            # break # Optionally stop polling on error

        except Exception as e:
            logger.exception(f"[{task_id}] Unexpected error during status polling: {e}")
            # break # Stop polling on unexpected errors

        await asyncio.sleep(STATUS_POLL_INTERVAL)


# --- WebSocket Handler ---

async def handler(websocket, path):
    """Handles incoming WebSocket connections and messages."""
    remote_addr = websocket.remote_address
    logger.info(f"Client connected: {remote_addr}")
    clients[websocket] = None # Initially not subscribed to any task

    try:
        async for message in websocket:
            try:
                data = json.loads(message)
                message_type = data.get("type") # Expecting frontend to send type
                payload = data.get("payload")
                api_key = data.get("api_key")
                form_id = data.get("form_id") # Get originating form ID

                logger.info(f"Received message type: {message_type} from {remote_addr}")
                # logger.debug(f"Payload: {payload}") # Be careful logging sensitive data like api_key

                if not api_key:
                    await send_to_client(websocket, "error", {"message": "API key is required."})
                    continue

                headers = {
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json"
                }

                endpoint_url = None
                if message_type == "generate":
                    endpoint_url = SONAUTO_API_URL_BASE
                elif message_type == "extend":
                    endpoint_url = f"{SONAUTO_API_URL_BASE}/extend"
                elif message_type == "inpaint":
                    endpoint_url = f"{SONAUTO_API_URL_BASE}/inpaint"
                elif message_type == "subscribe_status":
                    task_id = data.get("task_id")
                    if task_id:
                        logger.info(f"Client {remote_addr} subscribing to task {task_id}")
                        clients[websocket] = task_id # Update subscription
                        # Don't start polling here; assume polling might already be running
                        # or will be started by the generation request itself.
                        # If only subscribing without generating, maybe start polling?
                        # For now, rely on generation initiating the poll.
                        # We could send back a confirmation:
                        await send_to_client(websocket, "subscription_ack", {"task_id": task_id})
                    else:
                         await send_to_client(websocket, "error", {"message": "task_id required for subscription."})
                    continue # Skip API call for subscription message
                # Add unsubscribe handling if needed
                # elif message_type == "unsubscribe_status":
                #     if clients.get(websocket):
                #         logger.info(f"Client {remote_addr} unsubscribing from task {clients[websocket]}")
                #         clients[websocket] = None
                #     continue


                else:
                    logger.warning(f"Unknown message type received: {message_type}")
                    await send_to_client(websocket, "error", {"message": f"Unknown message type: {message_type}"})
                    continue

                if endpoint_url and payload:
                    try:
                        # Make the API call asynchronously
                         logger.info(f"Sending request to Sonauto API: {endpoint_url}")
                         # logger.debug(f"Payload for Sonauto: {json.dumps(payload)}")
                         async with asyncio.timeout(30): # Timeout for the API call
                            response = await asyncio.to_thread(
                                requests.post, endpoint_url, headers=headers, json=payload
                            )
                            response.raise_for_status() # Raise HTTPError for bad responses

                         response_data = response.json()
                         task_id = response_data.get("task_id")
                         logger.info(f"Sonauto API response successful: task_id={task_id}")

                         # Send task ID back to client immediately
                         await send_to_client(websocket, "generation_response", {
                             "task_id": task_id,
                             "form_id": form_id # Include form_id for routing response in frontend
                         })

                         if task_id:
                            # Update client's subscription and start polling
                            logger.info(f"Client {remote_addr} automatically subscribed to new task {task_id}")
                            clients[websocket] = task_id
                            asyncio.create_task(poll_status(websocket, task_id, api_key, payload)) # Start polling in background
                         else:
                             logger.error("No task_id received from Sonauto API.")
                             await send_to_client(websocket, "generation_response", {
                                 "error": "No task_id received from Sonauto API.",
                                 "form_id": form_id
                            ])


                    except requests.exceptions.HTTPError as e:
                        error_message = f"Sonauto API Error: {e.response.status_code}"
                        try:
                            error_detail = e.response.json() # Try to get more details
                            error_message += f" - {error_detail}"
                            logger.error(f"{error_message}", exc_info=False) # Log detail without full stack trace unless debug
                        except json.JSONDecodeError:
                             error_message += f" - {e.response.text}" # If response is not JSON
                             logger.error(f"{error_message}", exc_info=False)

                        await send_to_client(websocket, "generation_response", {"error": error_message, "form_id": form_id})

                    except asyncio.TimeoutError:
                         logger.error(f"Timeout calling Sonauto API endpoint {endpoint_url}")
                         await send_to_client(websocket, "generation_response", {"error": "Timeout calling Sonauto API.", "form_id": form_id})

                    except Exception as e:
                        logger.exception(f"Error processing {message_type} request:")
                        await send_to_client(websocket, "generation_response", {"error": f"Internal server error: {e}", "form_id": form_id})

            except json.JSONDecodeError:
                logger.error(f"Received invalid JSON from {remote_addr}")
                await send_to_client(websocket, "error", {"message": "Invalid JSON received."})
            except Exception as e:
                logger.exception(f"Error handling message from {remote_addr}:")
                # Attempt to send generic error back to client
                await send_to_client(websocket, "error", {"message": f"An internal error occurred: {e}"})

    except websockets.exceptions.ConnectionClosedOK:
        logger.info(f"Client disconnected normally: {remote_addr}")
    except websockets.exceptions.ConnectionClosedError as e:
        logger.warning(f"Client connection closed with error: {remote_addr} - {e}")
    except Exception as e:
        logger.exception(f"Unexpected error in connection handler for {remote_addr}:")
    finally:
        logger.info(f"Removing client: {remote_addr}")
        clients.pop(websocket, None)


# --- Main Execution ---

async def main():
    logger.info(f"Starting WebSocket server on {HOST}:{PORT}")
    async with websockets.serve(handler, HOST, PORT):
        await asyncio.Future() # Run forever

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logger.info("Server stopped by user.")
`;
        zip.file("app.py", appPyContent);

        // Add requirements.txt
        const requirementsContent = `
websockets>=11.0.0,<13.0.0
requests>=2.28.0,<3.0.0
python-dotenv>=0.20.0,<2.0.0
aiohttp>=3.8.0,<4.0.0 # Added explicitly if needed by websockets or for async requests
asyncio # Usually built-in, but good practice
`;
        zip.file("requirements.txt", requirementsContent);

         // Add README.md
        const readmeContent = `
# Sonauto API WebSocket Backend Proxy

This Python application acts as a WebSocket proxy between the Sonauto API Showcase frontend and the actual Sonauto API. It handles API key authentication, makes requests to Sonauto, and polls for status updates, relaying them back to the connected frontend client via WebSockets.

## Setup

1.  **Prerequisites:**
    *   Python 3.8+
    *   pip (Python package installer)

2.  **Create a Virtual Environment (Recommended):**
    \`\`\`bash
    python -m venv venv
    # Activate the environment:
    # On macOS/Linux:
    source venv/bin/activate
    # On Windows:
    .\\venv\\Scripts\\activate
    \`\`\`

3.  **Install Dependencies:**
    \`\`\`bash
    pip install -r requirements.txt
    \`\`\`

4.  **Environment Variables (Optional but Recommended):**
    Create a file named \`.env\` in the same directory as \`app.py\` to store configuration:
    \`\`\`.env
    # PORT=5000  # Optional: Define the port the server runs on (default: 5000)
    # HOST=0.0.0.0 # Optional: Define the host interface (default: 0.0.0.0)
    \`\`\`
    *   The \`HOST\` \`0.0.0.0\` makes the server accessible from other devices on your network. Use \`127.0.0.1\` to restrict it to only your local machine.

## Running the Server

Start the WebSocket server:

\`\`\`bash
python app.py
\`\`\`

The server will start listening on the configured host and port (e.g., \`ws://127.0.0.1:5000\` or \`ws://0.0.0.0:5000\`).

## Frontend Configuration

Ensure the \`WEBSOCKET_URL\` in your frontend's \`config.js\` file matches the address where this backend server is running.

Example \`config.js\`:
\`\`\`javascript
/* @tweakable WebSocket URL for real-time communication with the backend proxy */
export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; // Or your server's actual address if running elsewhere
\`\`\`

## How it Works

1.  The frontend connects to this WebSocket server.
2.  The frontend sends generation requests (like 'generate', 'extend', 'inpaint') along with the payload and the Sonauto API key over the WebSocket.
3.  This backend server receives the request, adds the API key to the headers, and forwards the request to the appropriate Sonauto API endpoint.
4.  Sonauto responds with a \`task_id\`.
5.  The backend sends the \`task_id\` back to the frontend.
6.  The backend starts polling the Sonauto \`GET /generations/{task_id}\` endpoint periodically.
7.  As status updates are received from Sonauto, the backend forwards them to the specific client that initiated the request via WebSocket messages (\`status_update\`).
8.  Polling stops when a final status ('SUCCESS' or 'FAILURE') is received.
`;
        zip.file("README.md", readmeContent);


        // Generate the zip file
        const content = await zip.generateAsync({ type: "blob" });

        // Save the zip file
        saveAs(content, "sonauto-websocket-backend.zip");

        button.textContent = 'Download Backend (.zip)';
        button.disabled = false;

    } catch (error) {
        console.error("Error creating zip file:", error);
        button.textContent = 'Error Zipping';
        alert("Failed to create the backend zip file. See console for details.");
         setTimeout(() => {
            button.textContent = 'Download Backend (.zip)';
            button.disabled = false;
        }, 3000);
    }
}


// --- Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
    // Connect WebSocket on load
    connectWebSocket();

    // Set default prompt strength from config
     document.getElementById('generate-prompt-strength').value = CONFIG.DEFAULT_PROMPT_STRENGTH;
     document.getElementById('extend-prompt-strength').value = CONFIG.DEFAULT_PROMPT_STRENGTH;
     document.getElementById('inpaint-prompt-strength').value = CONFIG.DEFAULT_PROMPT_STRENGTH;

    // Tab switching
    const tabsContainer = document.querySelector('.tabs');
    if (tabsContainer) {
        tabsContainer.addEventListener('click', handleTabSwitch);
    } else {
        console.error("Tabs container '.tabs' not found.");
    }

    // Form Submissions
    document.getElementById('generate-form')?.addEventListener('submit', (e) => handleFormSubmit(e, 'generate'));
    document.getElementById('extend-form')?.addEventListener('submit', (e) => handleFormSubmit(e, 'extend'));
    document.getElementById('inpaint-form')?.addEventListener('submit', (e) => handleFormSubmit(e, 'inpaint'));

    // Status Subscription
    document.getElementById('status-form')?.addEventListener('submit', handleStatusSubscription);

    // Audio Source Selection Change
    document.getElementById('extend-audio-source')?.addEventListener('change', handleAudioSourceChange);
    document.getElementById('inpaint-audio-source')?.addEventListener('change', handleAudioSourceChange);

    // Output Format Change (for bitrate enabling/disabling)
    document.getElementById('generate-output-format')?.addEventListener('change', handleFormatChange);
    document.getElementById('extend-output-format')?.addEventListener('change', handleFormatChange);
    document.getElementById('inpaint-output-format')?.addEventListener('change', handleFormatChange);

     // Download Backend Button
    document.getElementById('download-backend-button')?.addEventListener('click', downloadBackendZip);


    // Initial gallery load and subscription
    try {
        const initialSongs = room.collection(CONFIG.DB_COLLECTION_NAME).getList();
        renderGallery(initialSongs || []); // Render initially, even if empty list during load

        room.collection(CONFIG.DB_COLLECTION_NAME).subscribe((songs) => {
            console.log("Received updated song list from database:", songs.length, "items");
            renderGallery(songs);
        });
    } catch (error) {
         console.error("Error setting up gallery subscription:", error);
         document.getElementById('gallery-container').innerHTML = '<p>Error loading gallery. Check console.</p>';
    }

});