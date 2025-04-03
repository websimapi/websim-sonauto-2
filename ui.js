import * as config from './config.js';
import * as state from './state.js';
import * as gallery from './gallery.js'; // Needed for updateStatusDisplay -> saveSongToDatabase

// --- DOM Element References ---
export const elements = {
    apiKeyInput: document.getElementById('api-key'),
    tabButtons: document.querySelectorAll('.tab-button'),
    tabContents: document.querySelectorAll('.tab-content'),

    generateForm: document.getElementById('generate-form'),
    generateResponseOutput: document.getElementById('generate-response')?.querySelector('code'),
    generateTagsInput: document.getElementById('generate-tags'),
    generateLyricsInput: document.getElementById('generate-lyrics'),
    generatePromptInput: document.getElementById('generate-prompt'),
    generateInstrumentalCheckbox: document.getElementById('generate-instrumental'),
    generatePromptStrengthInput: document.getElementById('generate-prompt-strength'),
    generateSeedInput: document.getElementById('generate-seed'),
    generateWebhookUrlInput: document.getElementById('generate-webhook-url'),
    generateNumSongsSelect: document.getElementById('generate-num-songs'),
    generateOutputFormatSelect: document.getElementById('generate-output-format'),
    generateOutputBitRateSelect: document.getElementById('generate-output-bit-rate'),

    extendForm: document.getElementById('extend-form'),
    extendResponseOutput: document.getElementById('extend-response')?.querySelector('code'),
    extendAudioSourceSelect: document.getElementById('extend-audio-source'),
    extendAudioUrlGroup: document.getElementById('extend-audio-url-group'),
    extendAudioUploadGroup: document.getElementById('extend-audio-upload-group'),
    extendAudioUrlInput: document.getElementById('extend-audio-url'),
    extendAudioFileInput: document.getElementById('extend-audio-file'),
    extendTagsInput: document.getElementById('extend-tags'),
    extendLyricsInput: document.getElementById('extend-lyrics'),
    extendPromptInput: document.getElementById('extend-prompt'),
    extendInstrumentalCheckbox: document.getElementById('extend-instrumental'),
    extendPromptStrengthInput: document.getElementById('extend-prompt-strength'),
    extendSeedInput: document.getElementById('extend-seed'),
    extendWebhookUrlInput: document.getElementById('extend-webhook-url'),
    extendNumSongsSelect: document.getElementById('extend-num-songs'),
    extendOutputFormatSelect: document.getElementById('extend-output-format'),
    extendOutputBitRateSelect: document.getElementById('extend-output-bit-rate'),
    extendSideSelect: document.getElementById('extend-side'),
    extendDurationInput: document.getElementById('extend-duration'),
    extendCropDurationInput: document.getElementById('extend-crop-duration'),


    inpaintForm: document.getElementById('inpaint-form'),
    inpaintResponseOutput: document.getElementById('inpaint-response')?.querySelector('code'),
    inpaintAudioSourceSelect: document.getElementById('inpaint-audio-source'),
    inpaintAudioUrlGroup: document.getElementById('inpaint-audio-url-group'),
    inpaintAudioUploadGroup: document.getElementById('inpaint-audio-upload-group'),
    inpaintAudioUrlInput: document.getElementById('inpaint-audio-url'),
    inpaintAudioFileInput: document.getElementById('inpaint-audio-file'),
    inpaintTagsInput: document.getElementById('inpaint-tags'),
    inpaintLyricsInput: document.getElementById('inpaint-lyrics'),
    inpaintPromptInput: document.getElementById('inpaint-prompt'),
    inpaintInstrumentalCheckbox: document.getElementById('inpaint-instrumental'),
    inpaintPromptStrengthInput: document.getElementById('inpaint-prompt-strength'),
    inpaintSeedInput: document.getElementById('inpaint-seed'),
    inpaintWebhookUrlInput: document.getElementById('inpaint-webhook-url'),
    inpaintNumSongsSelect: document.getElementById('inpaint-num-songs'),
    inpaintOutputFormatSelect: document.getElementById('inpaint-output-format'),
    inpaintOutputBitRateSelect: document.getElementById('inpaint-output-bit-rate'),
    inpaintSectionsStartInput: document.getElementById('inpaint-sections-start'),
    inpaintSectionsEndInput: document.getElementById('inpaint-sections-end'),
    inpaintSelectionCropCheckbox: document.getElementById('inpaint-selection-crop'),

    statusForm: document.getElementById('status-form'),
    statusResponseOutput: document.getElementById('status-response')?.querySelector('code'),
    statusUpdatesDiv: document.getElementById('status-updates'),
    songLinksDiv: document.getElementById('song-links'),
    statusTaskIdInput: document.getElementById('status-task-id'),

    galleryContainer: document.getElementById('gallery-songs'),
    galleryTitle: document.getElementById('gallery-title'),
    galleryRefreshButton: document.getElementById('gallery-refresh'),
    gallerySortSelect: document.getElementById('gallery-sort'),

    downloadBackendButton: document.getElementById('download-backend-button'),
    attributionLink: document.getElementById('attribution-link'),
};

// --- UI Initialization ---

export function initTabs() {
    elements.tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            const targetId = button.dataset.target;
            if (!targetId) return;

            elements.tabButtons.forEach(btn => btn.classList.remove('active'));
            elements.tabContents.forEach(content => content.classList.remove('active'));

            button.classList.add('active');
            document.getElementById(targetId)?.classList.add('active');
        });
    });
    // Activate the first tab by default
    if (elements.tabButtons.length > 0) elements.tabButtons[0].classList.add('active');
    if (elements.tabContents.length > 0) elements.tabContents[0].classList.add('active');
}

export function initAudioSourceToggle(selectId, urlGroupId, uploadGroupId) {
    const sourceSelect = document.getElementById(selectId);
    const urlGroup = document.getElementById(urlGroupId);
    const uploadGroup = document.getElementById(uploadGroupId);

    if (!sourceSelect || !urlGroup || !uploadGroup) return;

    const toggleVisibility = () => {
        if (sourceSelect.value === 'url') {
            urlGroup.style.display = 'block';
            uploadGroup.style.display = 'none';
        } else {
            urlGroup.style.display = 'none';
            uploadGroup.style.display = 'block';
        }
    };

    sourceSelect.addEventListener('change', toggleVisibility);
    toggleVisibility(); // Initial state
}

export function initOutputFormatToggle(formatSelectId, bitRateSelectId) {
    const formatSelect = document.getElementById(formatSelectId);
    const bitRateSelect = document.getElementById(bitRateSelectId);

    if (!formatSelect || !bitRateSelect) return;

    const toggleBitRate = () => {
        const selectedFormat = formatSelect.value;
        const isEnabled = (selectedFormat === 'mp3' || selectedFormat === 'm4a');
        bitRateSelect.disabled = !isEnabled;
        if (!isEnabled) {
            bitRateSelect.value = ''; // Reset bit rate if disabled
        }
    };

    formatSelect.addEventListener('change', toggleBitRate);
    toggleBitRate(); // Initial check
}

export function configureAttributionLink() {
    const link = elements.attributionLink;
    if (!link) return;

    link.innerHTML = ''; // Clear existing

    const logoImg = document.createElement('img');
    logoImg.src = config.ATTRIBUTION_LOGO_PATH;
    logoImg.alt = 'Sonauto Logo';
    logoImg.style.width = `${config.ATTRIBUTION_LOGO_WIDTH}px`;
    logoImg.style.height = 'auto';
    logoImg.style.verticalAlign = 'middle';
    logoImg.style.marginRight = `${config.ATTRIBUTION_LOGO_MARGIN}px`;
    link.appendChild(logoImg);

    const textSpan = document.createElement('span');
    textSpan.textContent = config.ATTRIBUTION_TEXT;
    textSpan.style.verticalAlign = 'middle';
    link.appendChild(textSpan);

    Object.assign(link.style, {
        backgroundColor: config.ATTRIBUTION_BACKGROUND_COLOR,
        color: config.ATTRIBUTION_TEXT_COLOR,
        fontSize: `${config.ATTRIBUTION_FONT_SIZE}px`,
        padding: config.ATTRIBUTION_PADDING,
        borderRadius: `${config.ATTRIBUTION_BORDER_RADIUS}px`,
        border: `${config.ATTRIBUTION_BORDER_WIDTH}px solid ${config.ATTRIBUTION_BORDER_COLOR}`,
        top: `${config.ATTRIBUTION_TOP_POSITION}px`,
        right: `${config.ATTRIBUTION_RIGHT_POSITION}px`,
        bottom: 'auto',
        position: 'fixed',
        zIndex: '1000',
        textDecoration: 'none',
        display: 'inline-flex',
        alignItems: 'center',
    });
}

export function setApiKeyPlaceholder() {
    if (elements.apiKeyInput) {
        elements.apiKeyInput.placeholder = config.API_KEY_PLACEHOLDER;
    }
}

export function setDefaultFormValues() {
    // Generate Tab
    if (elements.generatePromptStrengthInput) elements.generatePromptStrengthInput.value = config.DEFAULT_PROMPT_STRENGTH;
    if (elements.generateNumSongsSelect) elements.generateNumSongsSelect.value = config.DEFAULT_NUM_SONGS;
    if (elements.generateOutputFormatSelect) elements.generateOutputFormatSelect.value = config.DEFAULT_OUTPUT_FORMAT;

    // Extend Tab
    if (elements.extendPromptStrengthInput) elements.extendPromptStrengthInput.value = config.DEFAULT_PROMPT_STRENGTH;
    if (elements.extendNumSongsSelect) elements.extendNumSongsSelect.value = config.DEFAULT_NUM_SONGS;
    if (elements.extendOutputFormatSelect) elements.extendOutputFormatSelect.value = config.DEFAULT_OUTPUT_FORMAT;
    if (elements.extendDurationInput) elements.extendDurationInput.placeholder = `e.g., ${config.DEFAULT_EXTEND_DURATION}`;

    // Inpaint Tab
    if (elements.inpaintPromptStrengthInput) elements.inpaintPromptStrengthInput.value = config.DEFAULT_PROMPT_STRENGTH;
    if (elements.inpaintNumSongsSelect) elements.inpaintNumSongsSelect.value = config.DEFAULT_NUM_SONGS;
    if (elements.inpaintOutputFormatSelect) elements.inpaintOutputFormatSelect.value = config.DEFAULT_OUTPUT_FORMAT;
    if (elements.inpaintSectionsStartInput) elements.inpaintSectionsStartInput.placeholder = `e.g., ${config.DEFAULT_INPAINT_START}`;
    if (elements.inpaintSectionsEndInput) elements.inpaintSectionsEndInput.placeholder = `e.g., ${config.DEFAULT_INPAINT_END}`;

    // Trigger initial state for dependent fields
    initOutputFormatToggle('generate-output-format', 'generate-output-bit-rate');
    initOutputFormatToggle('extend-output-format', 'extend-output-bit-rate');
    initOutputFormatToggle('inpaint-output-format', 'inpaint-output-bit-rate');
}

// --- UI Update Functions ---

export function getApiKey() {
    const key = elements.apiKeyInput?.value.trim();
    if (!key) {
        alert("Please enter your API Key in the Authentication section.");
        elements.apiKeyInput?.focus();
        return null;
    }
    return key;
}

export function displayResponse(outputElement, data) {
    if (outputElement) {
        outputElement.textContent = JSON.stringify(data, null, 2);
    }
}

export function displayError(outputElement, errorData) {
    console.error("Error:", errorData);
    const message = errorData.message || errorData.error || 'An unknown error occurred.';
    let detail = '';
    if (typeof errorData.detail === 'string') {
        detail = `\nDetail: ${errorData.detail}`;
    } else if (errorData.detail) {
         detail = `\nDetail: ${JSON.stringify(errorData.detail)}`;
    }

    if (outputElement) {
        outputElement.textContent = `Error: ${message}${detail}`;
        outputElement.closest('.response-output')?.classList.add('error'); // Optional: Add error class for styling
    } else {
        // Fallback if no specific output element is provided (e.g., connection errors)
        alert(`Error: ${message}${detail}`);
    }
}

export function updateStatusDisplay(taskId, statusData) {
    if (!elements.statusResponseOutput || !elements.statusUpdatesDiv || !elements.songLinksDiv) {
        console.error("Status display elements not found.");
        return;
    }

    // Only update display if the received task ID matches the one in the input field
    if (taskId !== elements.statusTaskIdInput?.value) {
        console.log(`Ignoring status update for ${taskId} (current view: ${elements.statusTaskIdInput?.value})`);
        return;
    }

    // Display latest full status object
    displayResponse(elements.statusResponseOutput, statusData);

    // Update history display
    const localHistory = state.getTaskStatusHistory(taskId);
    const historyToDisplay = localHistory || [{ status: statusData.status, timestamp: statusData.timestamp || new Date().toISOString(), error_message: statusData.error_message }];

    elements.statusUpdatesDiv.innerHTML = ''; // Clear previous history list
    historyToDisplay.slice().reverse().forEach(update => {
        const p = document.createElement('p');
        const statusClass = `status-${(update.status || 'UNKNOWN').replace(/ /g, '_')}`;
        p.classList.add(statusClass);
        const timestamp = update.timestamp ? new Date(update.timestamp).toLocaleString() : 'N/A';
        p.textContent = `${timestamp}: ${update.status || 'UNKNOWN'}`;
        if (update.status === 'FAILURE' && update.error_message) {
            p.textContent += ` - ${update.error_message}`;
        }
        elements.statusUpdatesDiv.appendChild(p);
    });

    // Update song links
    elements.songLinksDiv.innerHTML = ''; // Clear previous links
    if (statusData.status === 'SUCCESS' && statusData.song_paths?.length > 0) {
        statusData.song_paths.forEach((url, index) => {
            const a = document.createElement('a');
            a.href = url;
            a.textContent = `Download Song ${index + 1}`;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            elements.songLinksDiv.appendChild(a);

            // Attempt to save/update song in the gallery database
            gallery.saveOrUpdateGallerySong(taskId, url);
        });
    } else if (statusData.status === 'FAILURE') {
        // Optional: Add a prominent failure message if not already last in history
        const lastStatusElement = elements.statusUpdatesDiv.querySelector('p:first-child');
        if (lastStatusElement && !lastStatusElement.classList.contains('status-FAILURE')) {
            const p = document.createElement('p');
            p.classList.add('status-FAILURE');
            p.textContent = `Task Failed. Reason: ${statusData.error_message || 'Unknown error'}`;
             if (elements.statusUpdatesDiv.firstChild) {
                 elements.statusUpdatesDiv.insertBefore(p, elements.statusUpdatesDiv.firstChild);
             } else {
                 elements.statusUpdatesDiv.appendChild(p);
             }
        }
    }
}

export function updateStatusTaskId(taskId) {
    if (elements.statusTaskIdInput) {
        elements.statusTaskIdInput.value = taskId;
    }
}