import * as ui from './ui.js';
import * as config from './config.js';
import * as state from './state.js';
import * as socket from './socket.js'; // To send the final task

// --- Helper Functions ---

export function parseTags(tagsString) {
    if (!tagsString) return [];
    return tagsString.split(',').map(tag => tag.trim()).filter(tag => tag);
}

export async function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            // result is "data:audio/ogg;base64,..." - we only want the part after the comma
            const base64String = reader.result?.split(',')[1];
            if (base64String) {
                resolve(base64String);
            } else {
                reject(new Error("Failed to read file as base64."));
            }
        };
        reader.onerror = (error) => reject(error);
        reader.readAsDataURL(file);
    });
}

function applyParamPriority(payload, tags, lyrics, prompt) {
    let paramsCount = 0;
    // Use configured priority
    for (const param of config.GENERATION_PARAM_PRIORITY) {
        if (paramsCount >= config.MAX_CONTENT_PARAMS) break;

        if (param === "tags" && tags?.length > 0) {
            payload.tags = tags;
            paramsCount++;
        } else if (param === "lyrics" && lyrics) {
            payload.lyrics = lyrics;
            paramsCount++;
        } else if (param === "prompt" && prompt) {
            payload.prompt = prompt;
            paramsCount++;
        }
    }
    // If after priority logic, no content params were added (e.g., all were empty)
    // and it's an instrumental request, add default tags.
     if (paramsCount === 0 && payload.instrumental && config.DEFAULT_TAGS.length > 0) {
        payload.tags = config.DEFAULT_TAGS;
        console.log("Using default tags for instrumental request:", config.DEFAULT_TAGS);
     } else if (paramsCount === 0 && !payload.instrumental) {
        // If not instrumental and no params, it's an error (handled in validation)
     }

    return payload;
}

function cleanPayload(payload) {
    // Remove null/empty values only for specifically optional fields
     const optionalFields = ['seed', 'webhook_url', 'output_bit_rate', 'tags', 'lyrics', 'prompt', 'audio_url', 'audio_base64', 'extend_duration']; // Add other optional fields if necessary
     Object.keys(payload).forEach(key => {
         const value = payload[key];
         if (optionalFields.includes(key) && (value === null || value === '' || (Array.isArray(value) && value.length === 0))) {
              delete payload[key];
         }
         // Special handling for crop_duration which defaults to 0.0
         if (key === 'crop_duration' && (value === null || value === '')) {
              payload.crop_duration = 0.0;
         }
     });
     return payload;
}

function validateBasePayload(payload) {
     // Basic validation: ensure at least one content param if not instrumental
     if (!payload.instrumental && !payload.tags?.length && !payload.lyrics && !payload.prompt) {
         alert("Please provide at least one of: Tags, Lyrics, or Prompt for non-instrumental generation.");
         return false;
     }
     return true;
}


// --- Payload Creation Functions ---

export function createGeneratePayload() {
    const tags = parseTags(ui.elements.generateTagsInput?.value);
    const lyrics = ui.elements.generateLyricsInput?.value.trim() || null;
    const prompt = ui.elements.generatePromptInput?.value.trim() || null;

    let payload = {
        instrumental: ui.elements.generateInstrumentalCheckbox?.checked ?? false,
        prompt_strength: parseFloat(ui.elements.generatePromptStrengthInput?.value) || config.DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(ui.elements.generateSeedInput?.value) || null,
        webhook_url: ui.elements.generateWebhookUrlInput?.value.trim() || null,
        num_songs: parseInt(ui.elements.generateNumSongsSelect?.value) || config.DEFAULT_NUM_SONGS,
        output_format: ui.elements.generateOutputFormatSelect?.value || config.DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(ui.elements.generateOutputBitRateSelect?.value) || null
    };

    payload = applyParamPriority(payload, tags, lyrics, prompt);
    payload = cleanPayload(payload);

    if (!validateBasePayload(payload)) return null;

    return payload;
}

export async function createExtendPayload(outputElement) {
    const audioSource = ui.elements.extendAudioSourceSelect?.value;
    const audioUrlInput = ui.elements.extendAudioUrlInput;
    const audioFileInput = ui.elements.extendAudioFileInput;
    let audioData = {};

    try {
        if (audioSource === 'url') {
            const url = audioUrlInput?.value.trim();
            if (!url) { alert("Please provide an Audio URL."); return null; }
            audioData.audio_url = url;
        } else {
            if (!audioFileInput?.files || audioFileInput.files.length === 0) { alert("Please select an audio file to upload."); return null; }
            if (outputElement) outputElement.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
            if (outputElement) outputElement.textContent = 'Audio file read.'; // Clear reading message
        }
    } catch (error) {
        ui.displayError(outputElement, { message: `Error reading file: ${error.message}` });
        return null;
    }

    const tags = parseTags(ui.elements.extendTagsInput?.value);
    const lyrics = ui.elements.extendLyricsInput?.value.trim() || null;
    const prompt = ui.elements.extendPromptInput?.value.trim() || null;
    const extendDuration = parseFloat(ui.elements.extendDurationInput?.value);

    if (isNaN(extendDuration)) { alert("Please specify a valid Extend Duration."); return null; }
    if (extendDuration < 0 || extendDuration > 85.0) { alert("Extend Duration must be between 0 and 85.0 seconds."); return null; }


    let payload = {
        ...audioData,
        instrumental: ui.elements.extendInstrumentalCheckbox?.checked ?? false,
        prompt_strength: parseFloat(ui.elements.extendPromptStrengthInput?.value) || config.DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(ui.elements.extendSeedInput?.value) || null,
        webhook_url: ui.elements.extendWebhookUrlInput?.value.trim() || null,
        num_songs: parseInt(ui.elements.extendNumSongsSelect?.value) || config.DEFAULT_NUM_SONGS,
        output_format: ui.elements.extendOutputFormatSelect?.value || config.DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(ui.elements.extendOutputBitRateSelect?.value) || null,
        side: ui.elements.extendSideSelect?.value || 'right',
        extend_duration: extendDuration,
        crop_duration: parseFloat(ui.elements.extendCropDurationInput?.value) || 0.0
    };

    payload = applyParamPriority(payload, tags, lyrics, prompt);
    payload = cleanPayload(payload);

    if (!validateBasePayload(payload)) return null;

    return payload;
}

export async function createInpaintPayload(outputElement) {
     const audioSource = ui.elements.inpaintAudioSourceSelect?.value;
    const audioUrlInput = ui.elements.inpaintAudioUrlInput;
    const audioFileInput = ui.elements.inpaintAudioFileInput;
    let audioData = {};

     try {
        if (audioSource === 'url') {
            const url = audioUrlInput?.value.trim();
            if (!url) { alert("Please provide an Audio URL."); return null; }
            audioData.audio_url = url;
        } else {
            if (!audioFileInput?.files || audioFileInput.files.length === 0) { alert("Please select an audio file to upload."); return null; }
            if (outputElement) outputElement.textContent = 'Reading audio file...';
            audioData.audio_base64 = await readFileAsBase64(audioFileInput.files[0]);
             if (outputElement) outputElement.textContent = 'Audio file read.';
        }
    } catch (error) {
        ui.displayError(outputElement, { message: `Error reading file: ${error.message}` });
        return null;
    }

    const start = parseFloat(ui.elements.inpaintSectionsStartInput?.value);
    const end = parseFloat(ui.elements.inpaintSectionsEndInput?.value);
    const lyrics = ui.elements.inpaintLyricsInput?.value.trim(); // Required

    if (isNaN(start) || isNaN(end) || start < 0 || end <= start) { alert("Please enter valid start and end times (end must be > start)."); return null; }
    if (!lyrics) { alert("Lyrics are required for inpainting."); return null; }


    const tags = parseTags(ui.elements.inpaintTagsInput?.value);
    const prompt = ui.elements.inpaintPromptInput?.value.trim() || null;
    /* @tweakable Priority for inpaint: prompt or tags (lyrics is always sent) */
    const paramPriorityInpaint = ["prompt", "tags"];

    let payload = {
        ...audioData,
        lyrics: lyrics, // Required
        instrumental: ui.elements.inpaintInstrumentalCheckbox?.checked ?? false,
        prompt_strength: parseFloat(ui.elements.inpaintPromptStrengthInput?.value) || config.DEFAULT_PROMPT_STRENGTH,
        seed: parseInt(ui.elements.inpaintSeedInput?.value) || null,
        webhook_url: ui.elements.inpaintWebhookUrlInput?.value.trim() || null,
        num_songs: parseInt(ui.elements.inpaintNumSongsSelect?.value) || config.DEFAULT_NUM_SONGS,
        output_format: ui.elements.inpaintOutputFormatSelect?.value || config.DEFAULT_OUTPUT_FORMAT,
        output_bit_rate: parseInt(ui.elements.inpaintOutputBitRateSelect?.value) || null,
        sections: [[start, end]],
        selection_crop: ui.elements.inpaintSelectionCropCheckbox?.checked ?? false
    };

    // Inpaint specific priority: only one of tags or prompt allowed alongside lyrics
    for (const param of paramPriorityInpaint) {
         if (param === "tags" && tags?.length > 0) {
             payload.tags = tags;
             break;
         } else if (param === "prompt" && prompt) {
             payload.prompt = prompt;
             break;
         }
    }

    payload = cleanPayload(payload);

    // No need for validateBasePayload as lyrics are always required.

    return payload;
}


// --- API Interaction ---

export async function submitApiTask(type, apiKey, payload, outputElement) {
    // Clone payload for storage, omitting base64
    const payloadToStore = { ...payload };
    if (payloadToStore.audio_base64) {
        payloadToStore.audio_base64 = "<omitted_in_local_storage>";
    }

    // Emit the task via WebSocket
    // The socket handler will manage the response/error and update state/UI
    const success = socket.emitSubmitTask(type, apiKey, payload, payloadToStore);

    // Return true if emit was successful (doesn't guarantee API success yet)
    return success;
}
