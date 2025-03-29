/**
 * Configuration settings for the Sonauto API Showcase frontend.
 */

/* @tweakable Base URL for the Sonauto API or the local proxy backend */
export const API_BASE_URL = "https://api.sonauto.ai/v1"; // Default to official API
// export const API_BASE_URL = "http://127.0.0.1:5000"; // Example for local proxy

/* @tweakable Default value for prompt_strength parameter */
export const DEFAULT_PROMPT_STRENGTH = 2.3;

// Add other tweakable constants as needed
/* @tweakable Default number of songs to generate */
export const DEFAULT_NUM_SONGS = 1;

/* @tweakable Default output audio format */
export const DEFAULT_OUTPUT_FORMAT = 'ogg';

/* @tweakable Polling interval in milliseconds for checking task status */
export const STATUS_POLL_INTERVAL = 5000; // 5 seconds

