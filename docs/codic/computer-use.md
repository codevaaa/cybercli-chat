# Computer use in Codic

## Try a single window action

In a signed-in Windows x64 build open Settings → Computer use and select **Choose window**. Bring a supported window to the front and press Ctrl + Alt + Shift + W within 30 seconds. Review the application and choose minimize, maximize or restore. Continue starts a three-second countdown. Stop cancels the selection. A native dialog defaults to Cancel and approves only one action.

### Local commands and cancellation

Before selecting a window, type one instruction or choose **Dictate**. Stop the microphone to keep the clip in memory. Discard it to start over or choose **Transcribe with Gemini** to send the recording through Codeva for transcription. The microphone closes before window selection. Typed commands are interpreted locally. No transcript, audio or window contents appear in the recent action list.

Review the proposed action. A transcription that does not match one supported command blocks selection until you edit or clear it. Transcription cannot select a window, start the countdown or accept an approval. The Windows packaged test uses synthetic microphone audio and a simulated transcription response.

Once a window is selected, type a supported instruction such as **maximize window**, **window bada karo**, **विंडो बड़ा करो** or **restore**. The dropdown previews the proposed action. An unknown command or multiple commands disable Continue until you correct the text or choose a single action. Only the selected action and a temporary identifier cross the desktop bridge. The eight most recent results remain visible for this visit. Clear them at any time, or leave the settings page.

Press **Ctrl + Alt + Shift + X** from any app to cancel a pending selection, countdown or confirmation. Both temporary shortcuts are released when the session ends. Selection cannot start if the emergency key is already taken. Locking the screen, suspending the computer or signing out cancels pending access. An action already delivered to Windows cannot be recalled.

The feature supports the primary windows of Notepad, Paint, Visual Studio Code, Chrome, Microsoft Edge, Firefox, Brave, Word, Excel, PowerPoint and Notepad++. Windows dialogs and the current Codic process are excluded. A match uses the executable name for display. This is not a publisher verification.

The selected window handle stays in the main process. An opaque identifier expires after 60 seconds and is bound to the initiating window. Codic rechecks the target process, thread and window before dispatch. The result distinguishes a verified window state from a request that Windows did not confirm.

## Limits and next checks

The window adapter has no clipboard, screen reading, typing or model API. The [OpenSky project](https://github.com/saadkamal/opensky) is a broader desktop assistant with online and offline options. Its repository lists MIT licensing. No OpenSky binary, credentials, background service or code was bundled in this change. Offline speech recognition, model-generated plans and multi-step actions remain outside this version.

The Windows unit suite creates two test controls under one hidden parent and verifies the approved action affects only the first control. Also review shortcut conflicts, modal cancellation, session changes during approval and high-DPI settings on a packaged build. This initial feature does not grant ongoing agent access.
