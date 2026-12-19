# Computer use in Codic

## Try a single window action

In a signed-in Windows x64 build open Settings → Computer use and select **Choose window**. Bring a supported window to the front and press Ctrl + Alt + Shift + W within 30 seconds. Review the application and choose minimize, maximize or restore. Continue starts a three-second countdown. Stop cancels the selection. A native dialog defaults to Cancel and approves only one action.

The feature supports the primary windows of Notepad, Paint, Visual Studio Code, Chrome, Microsoft Edge, Firefox, Brave, Word, Excel, PowerPoint and Notepad++. Windows dialogs and the current Codic process are excluded. A match uses the executable name for display. This is not a publisher verification.

The selected window handle stays in the main process. An opaque identifier expires after 60 seconds and is bound to the initiating window. Codic rechecks the target process, thread and window before dispatch. The result distinguishes a verified window state from a request that Windows did not confirm.

## Limits and next checks

The adapter has no clipboard, screen reading, typing or model API. The [OpenSky project](https://github.com/saadkamal/opensky) is a broader desktop assistant with online and offline options. Its repository lists MIT licensing. No OpenSky binary, credentials, background service or code was bundled in this change. A text or voice controller would need a separate proposal UI, a visible per-step history and an emergency stop that remains available outside the main window.

The Windows unit suite creates two test controls under one hidden parent and verifies the approved action affects only the first control. Also review shortcut conflicts, modal cancellation, session changes during approval and high-DPI settings on a packaged build. This initial feature does not grant ongoing agent access.
