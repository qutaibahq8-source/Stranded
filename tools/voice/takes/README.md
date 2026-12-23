# Your own recordings

Put a clean recording here to replace any spoken line in the game: an actor, or a voice service such as ElevenLabs.

1. Find the line's `id` and text in `web/js/voice/script.json`.
2. Save the recording as `<id>.wav` (or `.mp3`, `.m4a`, `.ogg`, `.flac`), with no music and no effects. The radio, headset and distance effects are added for you.
3. Run `tools/voice/make_voice.py` (the top of that file says how), then `npm run build`.

Cutscene shots follow the length of their lines, so a slower or faster reading still fits.
