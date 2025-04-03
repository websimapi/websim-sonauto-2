/**
 * Configuration settings for the Sonauto API Showcase frontend.
 */

/* @tweakable WebSocket URL for real-time communication with the backend proxy */
export const WEBSOCKET_URL = "ws://127.0.0.1:5000";

/* @tweakable Default value for prompt_strength parameter */
export const DEFAULT_PROMPT_STRENGTH = 2.3;

/* @tweakable Default number of songs to generate */
export const DEFAULT_NUM_SONGS = 1;

/* @tweakable Default output audio format */
export const DEFAULT_OUTPUT_FORMAT = 'ogg';

/* @tweakable Title to display for the gallery section */
export const GALLERY_TITLE = "Generated Music Gallery";

/* @tweakable Max number of songs to display in the gallery */
export const GALLERY_MAX_DISPLAY = 20;

/* @tweakable Default gallery sort order ('newest', 'oldest', 'most-liked') */
export const GALLERY_DEFAULT_SORT = 'newest';

/* @tweakable Allow users to like songs in gallery */
export const GALLERY_ENABLE_LIKES = true;

/* @tweakable If true, users can only like each song once */
export const GALLERY_LIKES_ONCE_PER_USER = true;

/* @tweakable Enable detailed song view modal when a gallery card is clicked */
export const GALLERY_ENABLE_DETAILED_VIEW = true;

/* @tweakable Maximum height of the detailed view modal (in px) */
export const DETAILED_VIEW_MAX_HEIGHT = 600;

/* @tweakable Width of the detailed view modal (in px) */
export const DETAILED_VIEW_WIDTH = 650;

/* @tweakable Background color for the modal overlay */
export const MODAL_OVERLAY_BACKGROUND = "rgba(0, 0, 0, 0.7)";

/* @tweakable Border radius for the modal content (in px) */
export const MODAL_CONTENT_BORDER_RADIUS = 8;

/* @tweakable Font size for the modal close button (in px) */
export const MODAL_CLOSE_BUTTON_SIZE = 24;

/* @tweakable Animation duration for modal transitions (in ms) */
export const MODAL_ANIMATION_DURATION = 300; // Note: CSS needs to use this variable if we want dynamic duration

/* @tweakable Whether to store task metadata locally when tasks are submitted */
export const ENABLE_TASK_STORAGE = true;

/* @tweakable Maximum number of task metadata entries to keep in memory */
export const MAX_TASK_STORAGE = 50;

/* @tweakable Default tags to use if no tags/prompt/lyrics are provided (for instrumental requests) */
export const DEFAULT_TAGS = ["sonauto", "ai-music"];

/* @tweakable Priority order for generation parameters (tags, lyrics, prompt) when more than MAX_CONTENT_PARAMS are provided */
export const GENERATION_PARAM_PRIORITY = ["lyrics", "prompt", "tags"];

/* @tweakable Maximum number of content parameters (tags, lyrics, prompt) to include in API calls */
export const MAX_CONTENT_PARAMS = 2;

/* @tweakable Attribution link text */
export const ATTRIBUTION_TEXT = "Powered by Sonauto";

/* @tweakable Path to the attribution logo image */
export const ATTRIBUTION_LOGO_PATH = "/sonauto.png"; // Using the provided asset path

/* @tweakable Attribution link background color */
export const ATTRIBUTION_BACKGROUND_COLOR = "#000000";

/* @tweakable Attribution link text color */
export const ATTRIBUTION_TEXT_COLOR = "white";

/* @tweakable Attribution link font size (in px) */
export const ATTRIBUTION_FONT_SIZE = 14;

/* @tweakable Attribution link padding (CSS format string, e.g., "8px 15px") */
export const ATTRIBUTION_PADDING = "8px 15px 8px 15px"; // Adjusted default padding

/* @tweakable Attribution link border radius (in px) */
export const ATTRIBUTION_BORDER_RADIUS = 4;

/* @tweakable Attribution link border color */
export const ATTRIBUTION_BORDER_COLOR = "#df1d48";

/* @tweakable Attribution link border width (in px) */
export const ATTRIBUTION_BORDER_WIDTH = 2;

/* @tweakable Attribution link logo width (in px) */
export const ATTRIBUTION_LOGO_WIDTH = 24;

/* @tweakable Attribution link logo margin-right (space between logo and text, in px) */
export const ATTRIBUTION_LOGO_MARGIN = 8;

/* @tweakable Position from top of screen (in px) */
export const ATTRIBUTION_TOP_POSITION = 15;

/* @tweakable Position from right of screen (in px) */
export const ATTRIBUTION_RIGHT_POSITION = 15;

/* @tweakable Whether to automatically subscribe to status updates via WebSocket when a task is created */
export const AUTO_SUBSCRIBE_STATUS = true;

/* @tweakable Whether to store status update history locally in task metadata */
export const STORE_STATUS_HISTORY = true;

/* @tweakable Maximum number of status entries to store per task in local metadata */
export const MAX_STATUS_HISTORY = 20;

/* @tweakable Whether to store prompt parameters locally with task metadata */
export const STORE_PROMPT_DATA = true;

/* @tweakable Which prompt parameters to store (if STORE_PROMPT_DATA is true) */
export const PROMPT_DATA_FIELDS = ["tags", "prompt", "lyrics", "instrumental", "prompt_strength", "seed", "side", "extend_duration", "crop_duration", "sections", "selection_crop", "num_songs", "output_format", "output_bit_rate"];

/* @tweakable Text shown while gallery songs are loading */
export const GALLERY_LOADING_TEXT = "Loading songs...";

/* @tweakable Text shown in gallery when no songs are available */
export const GALLERY_EMPTY_TEXT = "No songs generated yet.";

/* @tweakable Placeholder text for API Key input */
export const API_KEY_PLACEHOLDER = "your_api_key_here";

/* @tweakable Base URL for the backend API proxy (used for backend download instructions, not actual API calls) */
export const BACKEND_HTTP_URL = "http://127.0.0.1:5000";

/* @tweakable Default Extend Duration (seconds) */
export const DEFAULT_EXTEND_DURATION = 45.0;

/* @tweakable Default Inpaint Section Start (seconds) */
export const DEFAULT_INPAINT_START = 10.0;

/* @tweakable Default Inpaint Section End (seconds) */
export const DEFAULT_INPAINT_END = 25.0;