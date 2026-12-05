export const POWER_PATHS = {
  shield: "M12 2L21 6V12C21 17 16 21 12 23C8 21 3 17 3 12V6ZM8 12L11 15L16 9",
  triple: "M5 21V4M2 7L5 4L8 7M12 21V2M9 5L12 2L15 5M19 21V4M16 7L19 4L22 7",
  laser: "M14 2L4 14H11L10 22L21 9H13Z",
  freeze:
    "M12 2V22M3 7L21 17M3 17L21 7M9 4L12 7L15 4M9 20L12 17L15 20M3 11L7 9L7 5M17 19L17 15L21 13M3 13L7 15L7 19M17 5L17 9L21 11",
};
export const powerIcon = (type) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${POWER_PATHS[type]}"/></svg>`;
