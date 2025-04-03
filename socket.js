import { io } from "socket.io-client";
import * as ui from './ui.js';
import * as state from './state.js';
import * as config from './config.js'; // For AUTO_SUBSCRIBE_STATUS

let socket = null;
let currentWebSocketUrl = null;

export function isConnected() {
    return socket?.connected;
}

export function connectWebSocket(websocketUrl) {
    if (socket && socket.connected && currentWebSocketUrl === websocketUrl) {
        console.log("WebSocket already connected to:", websocketUrl);
        return;
    }

    if (socket) {
        console.log("Disconnecting previous WebSocket connection...");
        socket.disconnect();
        socket.off(); // Remove all listeners
        socket = null;
    }

    currentWebSocketUrl = websocketUrl;
    console.log(`Attempting to connect WebSocket to: ${websocketUrl}...`);

    try {
        socket = io(websocketUrl, {
            transports: ['websocket', 'polling'], // Try WebSocket first
            reconnectionAttempts: 3, // Optional: Limit reconnection attempts
            /* @tweakable Timeout for websocket connection attempts (ms) */
            timeout: 5000,
        });

        setupEventListeners();

    } catch (error) {
        console.error("Failed to initialize Socket.IO:", error);
        ui.displayError(ui.elements.generateResponseOutput, { // Display error in a default location
            message: `Failed to initialize WebSocket connection: ${error.message}`
        });
    }
}

function setupEventListeners() {
    if (!socket) return;

    socket.on('connect', () => {
        console.log('WebSocket connected successfully. ID:', socket.id);
        // Optional: Update UI to show connected status
        // e.g., document.body.classList.add('socket-connected');
    });

    socket.on('disconnect', (reason) => {
        console.warn('WebSocket disconnected:', reason);
        // Optional: Update UI to show disconnected status
        // e.g., document.body.classList.remove('socket-connected');
        if (reason === 'io server disconnect') {
            // the disconnection was initiated by the server, you need to reconnect manually
            // connectWebSocket(currentWebSocketUrl); // Be careful with auto-reconnect loops
            console.log("Server disconnected socket. Manual reconnection might be needed.");
        }
        // else the socket will automatically try to reconnect for other reasons
    });

    socket.on('connect_error', (error) => {
        console.error('WebSocket connection error:', error);
        ui.displayError(ui.elements.generateResponseOutput, { // Display error in a default location
            message: `WebSocket connection failed: ${error.message}. Is the backend running at ${currentWebSocketUrl}?`
        });
        // e.g., document.body.classList.remove('socket-connected');
    });

    socket.on('task_response', (data) => {
        console.log('Received task_response:', data);
        let outputElement;
        switch (data.requestType) {
            case 'generate': outputElement = ui.elements.generateResponseOutput; break;
            case 'extend': outputElement = ui.elements.extendResponseOutput; break;
            case 'inpaint': outputElement = ui.elements.inpaintResponseOutput; break;
            default:
                console.warn("Unknown task type in response:", data.requestType);
                outputElement = ui.elements.generateResponseOutput; // Fallback display
        }

        if (!data || !data.response) {
            ui.displayError(outputElement, { message: "Received invalid task response from server." });
            return;
        }

        ui.displayResponse(outputElement, data.response);

        const taskId = data.response.task_id;
        if (taskId) {
            // Store task metadata using the original payload (without base64)
            state.storeTaskData(taskId, data.requestType, data.originalPayload || {});
            state.setLastSubmittedTaskId(taskId); // Store for potential auto-subscribe

            // Update the status form input field
            ui.updateStatusTaskId(taskId);

            // Note: Auto-subscription is now handled in the main.js submit handlers after calling submitApiTask
            // This keeps socket.js focused on receiving/emitting.
        } else {
            ui.displayError(outputElement, { message: "Task submitted, but no task_id received in response.", detail: data.response });
        }
    });

    socket.on('status_update', (data) => {
        console.log('Received status_update:', data);
        if (!data || !data.taskId || !data.statusData) {
            console.error("Received invalid status update:", data);
            return;
        }
        const { taskId, statusData } = data;

        // Store status update in local task metadata
        state.storeStatusUpdate(taskId, statusData);

        // Update the UI display (checks internally if this task is being viewed)
        ui.updateStatusDisplay(taskId, statusData);
    });

    socket.on('api_error', (errorData) => {
        console.error('Received API Error from Backend:', errorData);
        let outputElement;

        // Determine where to display the error based on context or request type
        if (errorData.context === 'status_polling') {
            outputElement = ui.elements.statusResponseOutput;
        } else {
            switch (errorData.requestType) {
                case 'generate': outputElement = ui.elements.generateResponseOutput; break;
                case 'extend': outputElement = ui.elements.extendResponseOutput; break;
                case 'inpaint': outputElement = ui.elements.inpaintResponseOutput; break;
                case 'status': outputElement = ui.elements.statusResponseOutput; break; // Initial status request error
                default:
                    console.warn("API error for unknown request type:", errorData.requestType, "Displaying in generate tab.");
                    outputElement = ui.elements.generateResponseOutput; // Default display area
            }
        }
        ui.displayError(outputElement, errorData);

        // If it was a status polling error, update the status display area too
        if (errorData.context === 'status_polling' && ui.elements.statusUpdatesDiv) {
            ui.elements.statusUpdatesDiv.innerHTML += `<p class="status-FAILURE">Error polling status: ${errorData.message || errorData.detail || 'Unknown error'}</p>`;
        }
    });

}

// --- Emit Functions ---

export function emitSubmitTask(type, apiKey, payload, originalPayloadForStorage) {
    if (!isConnected()) {
        console.error("Cannot submit task: WebSocket not connected.");
        alert("WebSocket is not connected. Please ensure the backend is running and refresh the page.");
        return false;
    }
    console.log(`Emitting 'submit_task' for : ${type}`);
    socket.emit('submit_task', {
        type: type,
        apiKey: apiKey,
        payload: payload,
        originalPayloadForStorage: originalPayloadForStorage // Send the storable version
    });
    return true; // Indicate emit was attempted
}

export function emitGetStatus(apiKey, taskId) {
    if (!isConnected()) {
        console.error("Cannot get status WebSocket not connected.");
        // Don't alert here, let the calling handler manage UI feedback
        return false;
    }
    console.log(`Emitting 'get_status' for task: ${taskId}`);
    socket.emit('get_status', {
        apiKey: apiKey,
        taskId: taskId
    });
    return true;
}