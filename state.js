import * as config from './config.js';

/* @tweakable In-memory storage for task metadata. Key: taskId, Value: { type, tags, prompt, lyrics, status_history, prompt_data } */
const taskDataStore = {};
let lastSubmittedTaskId = null;

export function storeTaskData(taskId, type, payload) {
    if (!config.ENABLE_TASK_STORAGE || !taskId) return;

    // Create a copy of the prompt data fields specified in config
    const promptData = {};
    if (config.STORE_PROMPT_DATA && payload) {
        for (const field of config.PROMPT_DATA_FIELDS) {
            if (payload[field] !== undefined && payload[field] !== null && payload[field] !== '') {
                 // Only store fields that have a meaningful value
                promptData[field] = payload[field];
            }
        }
    }

    // Safely access payload properties with fallbacks
    taskDataStore[taskId] = {
        type: type || 'unknown',
        tags: payload?.tags || (config.DEFAULT_TAGS.length > 0 ? config.DEFAULT_TAGS : []), // Use default tags if payload.tags is missing/empty
        prompt: payload?.prompt || '',
        lyrics: payload?.lyrics || '',
        status_history: [], // Initialize empty status history
        prompt_data: promptData, // Store filtered prompt data
        first_seen: Date.now() // Add timestamp for potential LRU cleanup
    };

    // Limit storage size by removing oldest entries if needed (using first_seen)
    const taskIds = Object.keys(taskDataStore);
    if (taskIds.length > config.MAX_TASK_STORAGE) {
        // Find the oldest task
         let oldestTaskId = taskIds[0];
         let oldestTime = taskDataStore[oldestTaskId].first_seen || 0;

         for (let i = 1; i < taskIds.length; i++) {
             const currentTaskId = taskIds[i];
             const currentTime = taskDataStore[currentTaskId].first_seen || 0;
             if (currentTime < oldestTime) {
                 oldestTime = currentTime;
                 oldestTaskId = currentTaskId;
             }
         }
        console.log(`Task store limit (${config.MAX_TASK_STORAGE}) reached. Removing oldest task: ${oldestTaskId}`);
        delete taskDataStore[oldestTaskId];
    }
     // console.log("Stored task data:", taskId, taskDataStore[taskId]);
}

export function storeStatusUpdate(taskId, statusData) {
    if (!config.STORE_STATUS_HISTORY || !taskId || !taskDataStore[taskId] || !statusData) return;

    const task = taskDataStore[taskId];
    if (!task.status_history) {
        task.status_history = []; // Ensure history array exists
    }

    // Create a simplified status entry
    const statusEntry = {
        status: statusData.status,
        timestamp: statusData.timestamp || new Date().toISOString(),
        error_message: statusData.error_message || null
    };

    // Avoid flooding history: only add if status text changed or it's the first entry
    const lastStatus = task.status_history[task.status_history.length - 1];
    if (!lastStatus || lastStatus.status !== statusEntry.status) {
        task.status_history.push(statusEntry);

        // Limit history size per task
        if (task.status_history.length > config.MAX_STATUS_HISTORY) {
            task.status_history.shift(); // Remove oldest entry
        }
         // console.log("Stored status update:", taskId, statusEntry.status);
    } else {
        // Optional: Update timestamp of the last identical status entry
        lastStatus.timestamp = statusEntry.timestamp;
    }
}

export function getTaskData(taskId) {
    return taskDataStore[taskId] || null;
}

export function getTaskStatusHistory(taskId) {
     return taskDataStore[taskId]?.status_history || null;
}

export function setLastSubmittedTaskId(taskId) {
    lastSubmittedTaskId = taskId;
}

export function getLastSubmittedTaskId() {
    return lastSubmittedTaskId;
}