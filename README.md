<p align="center">
  <img src="dist/icon.png" width="72" height="72" alt="Idea Orbit icon">
</p>

<h1 align="center">Idea Orbit</h1>

Idea Orbit is a visual project planner. Map ideas, tasks, and notes on a canvas, link related items, and exchange Markdown files with Obsidian. Use the EN/RU switch in the toolbar to change the interface language. Choose project and idea icons when creating an item or editing its details.

## Run locally

Requires Python 3. From the repository directory, run:

```sh
python launch.py
```

The launcher opens `http://127.0.0.1:4173/` in your default browser. It runs offline and uses no third-party packages. To run the server in the foreground, use `python launch.py --serve`.

### Windows desktop shortcut

Run this once in PowerShell, then double-click **Idea Orbit** on your desktop:

```powershell
.\scripts\Install-Shortcut.ps1
```

Run the installer again if you move the checkout.

## Workspace data

Projects are saved in your browser profile at `http://127.0.0.1:4173/`. Use the Obsidian panel to export Markdown or import it from an existing workspace. Each browser profile and site address has its own workspace.

## Source

The app is plain HTML, CSS, and JavaScript in `dist/`. Edit those files directly and refresh the browser.
