import * as config from './config.js';
import * as ui from './ui.js';
import * as api from './api.js';
import * as socket from './socket.js';
import * as gallery from './gallery.js';
import * as state from './state.js';
import * as backend from './backend.js';

/**
 * --- Main Application Setup ---
 */
function initializeApp() {
    console.log("Initializing Sonauto Showcase App...");

    // 1. Initialize UI Elements and Basic Handlers
    ui.initTabs();
    ui.initAudioSourceToggle('extend-audio-source', 'extend-audio-url-group', 'extend-audio-upload-group');
    ui.initAudioSourceToggle('inpaint-audio-source', 'inpaint-audio-url-group', 'inpaint-audio-upload-group');
    ui.initOutputFormatToggle('generate-output-format', 'generate-output-bit-rate');
    ui.initOutputFormatToggle('extend-output-format', 'extend-output-bit-rate');
    ui.initOutputFormatToggle('inpaint-output-format', 'inpaint-output-bit-rate');
    ui.configureAttributionLink();
    ui.setApiKeyPlaceholder();
    ui.setDefaultFormValues(); // Set defaults from config

    // 2. Initialize WebSocket Connection
    socket.connectWebSocket(config.WEBSOCKET_URL);

    // 3. Initialize Gallery (including Database/Websim)
    gallery.initGallery();

    // 4. Setup Main Event Listeners
    setupEventListeners();

    console.log("App Initialized.");
}

/**
 * --- Setup Core Event Listeners ---
 */
function setupEventListeners() {
    // --- Form Submissions ---
    ui.elements.generateForm?.addEventListener('submit', handleGenerateSubmit);
    ui.elements.extendForm?.addEventListener('submit', handleExtendSubmit);
    ui.elements.inpaintForm?.addEventListener('submit', handleInpaintSubmit);

    // --- Status Check ---
    ui.elements.statusForm?.addEventListener('submit', handleStatusSubmit);

    // --- Gallery Interaction ---
    ui.elements.galleryRefreshButton?.addEventListener('click', gallery.loadGallerySongs);
    ui.elements.gallerySortSelect?.addEventListener('change', gallery.loadGallerySongs);

    // --- Backend Download ---
    ui.elements.downloadBackendButton?.addEventListener('click', backend.handleBackendDownload);
}

// --- Event Handler Functions ---

async function handleGenerateSubmit(e) {
    e.preventDefault();
    const apiKey = ui.getApiKey();
    if (!apiKey) return; // getApiKey shows alert

    const payload = api.createGeneratePayload();
    if (!payload) return; // Validation failed inside createGeneratePayload

    const outputElement = ui.elements.generateResponseOutput;
    if (!socket.isConnected()) {
        ui.displayError(outputElement, { message: "WebSocket not connected." });
        return;
    }

    outputElement.textContent = 'Sending request...';
    const submitted = await api.submitApiTask('generate', apiKey, payload, outputElement);

    if (submitted && config.AUTO_SUBSCRIBE_STATUS && state.getLastSubmittedTaskId()) {
         socket.emitGetStatus(apiKey, state.getLastSubmittedTaskId());
    }
}

async function handleExtendSubmit(e) {
    e.preventDefault();
    const apiKey = ui.getApiKey();
    if (!apiKey) return;

    const outputElement = ui.elements.extendResponseOutput;
    const payload = await api.createExtendPayload(outputElement); // Pass outputElement for potential file reading status
    if (!payload) return; // Validation or file reading failed

    if (!socket.isConnected()) {
        ui.displayError(outputElement, { message: "WebSocket not connected." });
        return;
    }

    outputElement.textContent = 'Sending request...';
    const submitted = await api.submitApiTask('extend', apiKey, payload, outputElement);

     if (submitted && config.AUTO_SUBSCRIBE_STATUS && state.getLastSubmittedTaskId()) {
         socket.emitGetStatus(apiKey, state.getLastSubmittedTaskId());
     }
}

async function handleInpaintSubmit(e) {
    e.preventDefault();
    const apiKey = ui.getApiKey();
    if (!apiKey) return;

    const outputElement = ui.elements.inpaintResponseOutput;
    const payload = await api.createInpaintPayload(outputElement); // Pass outputElement for potential file reading status
    if (!payload) return; // Validation or file reading failed

    if (!socket.isConnected()) {
        ui.displayError(outputElement, { message: "WebSocket not connected." });
        return;
    }

    outputElement.textContent = 'Sending request...';
    const submitted = await api.submitApiTask('inpaint', apiKey, payload, outputElement);

     if (submitted && config.AUTO_SUBSCRIBE_STATUS && state.getLastSubmittedTaskId()) {
         socket.emitGetStatus(apiKey, state.getLastSubmittedTaskId());
     }
}

function handleStatusSubmit(e) {
    e.preventDefault();
    const apiKey = ui.getApiKey();
    if (!apiKey) return;

    const taskId = ui.elements.statusTaskIdInput?.value.trim();
    if (!taskId) {
        alert("Please enter a Task ID.");
        return;
    }

    const outputElement = ui.elements.statusResponseOutput;
    if (!socket.isConnected()) {
        ui.displayError(outputElement, { message: "WebSocket not connected." });
        return;
    }

    // Clear previous results
    outputElement.textContent = 'Requesting status updates...';
    ui.elements.statusUpdatesDiv.innerHTML = '';
    ui.elements.songLinksDiv.innerHTML = '';

    socket.emitGetStatus(apiKey, taskId);
}


// --- Initialize the Application on DOMContentLoaded ---
document.addEventListener('DOMContentLoaded', initializeApp);