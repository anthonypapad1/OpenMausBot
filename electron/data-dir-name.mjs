// The desktop's data folder under the home folder. Corso's own name, so it never shares OpenMausBot's ~/.openmausbot
// (bots, chats, settings) on a Mac that has both. Used by main.mjs (desktopDataDir and named environments),
// save-file.mjs (which files a bot may save) and cloud-sync.mjs (folders never synced).
export const DATA_DIR_NAME = ".corso";
