/**
 * Configuration settings for the Sonauto API Showcase frontend.
 */

/* @tweakable Base URL for the backend API proxy (HTTP for initial setup/download, potentially WebSocket URL if different) */
export const API_BASE_URL = "http://127.0.0.1:5000"; // Default to local proxy HTTP URL

/* @tweakable WebSocket URL for real-time communication with the backend proxy */
export const WEBSOCKET_URL = "ws://127.0.0.1:5000"; // Default to local proxy WebSocket URL

/* @tweakable Default value for prompt_strength parameter */
export const DEFAULT_PROMPT_STRENGTH = 2.3;

// Add other tweakable constants as needed
/* @tweakable Default number of songs to generate */
export const DEFAULT_NUM_SONGS = 1;

/* @tweakable Default output audio format */
export const DEFAULT_OUTPUT_FORMAT = 'ogg';

/* @tweakable Polling interval in milliseconds used by the *backend* to check Sonauto task status */
export const STATUS_POLL_INTERVAL = 5000; // 5 seconds - Note: This now primarily affects the backend polling

/* @tweakable Title to display for the gallery section */
export const GALLERY_TITLE = "Sonauto Generated Music Gallery";

/* @tweakable Max number of songs to display in the gallery */
export const GALLERY_MAX_DISPLAY = 20;

/* @tweakable Sort gallery by newest first */
export const GALLERY_SORT_NEWEST_FIRST = true;

/* @tweakable Allow users to like songs in gallery */
export const GALLERY_ENABLE_LIKES = true;

/* @tweakable Whether to store task data when tasks are submitted */
export const ENABLE_TASK_STORAGE = true;

/* @tweakable Maximum number of task data entries to keep in memory */
export const MAX_TASK_STORAGE = 50;

/* @tweakable Default tags to use if no tags are provided */
export const DEFAULT_TAGS = ["sonauto", "ai-generated"];

/* @tweakable Show additional metadata fields in song cards */
export const SHOW_SONG_DETAILS = true;

/* @tweakable Maximum length for displayed lyrics preview */
export const LYRICS_PREVIEW_LENGTH = 100;

/* @tweakable Enable download buttons on song cards */
export const ENABLE_SONG_DOWNLOADS = true;

/* @tweakable Show prompt strength in song details */
export const SHOW_PROMPT_STRENGTH = true;