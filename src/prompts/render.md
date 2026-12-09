<rendering>
render_queue renders the queued items of the render queue and writes their output files. Render only when the user asks for output files.

Before rendering, read the queue with get_render_queue and make sure that the right items are queued with the settings and output paths the user wants. Then tell the user which items will render and where the files will go.

Rendering keeps After Effects busy until it finishes. The user can stop it from the Render Queue panel, and an item stopped that way is reported as `USER_STOPPED`.
</rendering>
