<img src="docs/icon.png" width="96" alt="Deskling icon. One red horn and one blue horn">

# Deskling (정리하뇽)

[한국어](README.md) | English

Deskling is a small character that walks around your Windows desktop and carries files into folders.

**This is a test release.** With `Tidy on its own` turned on, it moves files one by one when the right folder is clear. You can undo moves in `History`.

- Shortcuts and files in use stay where they are. File dates do not matter. When it tidies on its own, it waits until a file is at least one minute old.
- If the app or PC shuts down midway, the approved list is kept. Next time, Deskling asks whether to finish, and moves files only after you press `Continue`. Files that are gone or changed are skipped.
- Files you uncheck in `Start tidying` are not moved. Files you put back are not moved again on its own.
- `Start tidying` shows a plan, and only the files you confirm are moved. `Tidy on its own` moves files without asking.
- `Folder names` sets the folder used for each file type.
- If a folder already has a file with the same name, nothing is overwritten and the file stays put.
- Files in use are moved after you close them.

![Practice desktop with sample files](docs/practice.png)

## Install

1. Download `Deskling_0.5.1_x64-setup.exe` from [Releases](../../releases/latest).
2. Run it. Administrator rights are not needed.
3. A consent screen opens the first time. Choose a tidying level and start. Turn `Tidy on its own` on or off in the right-click menu.

The installer is not code signed, so Windows may show an `Unknown publisher` warning. Compare the file with the SHA-256 value in the release notes, then choose `More info` > `Run anyway`.

Deskling runs on 64-bit Windows 10 or later. If your PC does not have WebView2, which draws the app's windows, the installer downloads it from Microsoft.

The app follows your Windows language: Korean on Korean Windows, English on all others. You can change it in `About Deskling`.

## How to use

| Action | Result |
|---|---|
| Click | Open the history of moves |
| Double-click | Switch between Easy Deskling (slow) and Zippy Deskling (fast) |
| Drag | Move the character |
| Right-click | Open the menu |

### Right-click menu

| Group | Items |
|---|---|
| Do now | Start tidying, Ask AI to tidy, Identical files, History |
| How to tidy | Tidy on its own, Mode, Tidying level, Folder names |
| Desktop | Desktop theme, Turn off Windows auto arrange |
| Character | Always on top, Hide Deskling |
| App | About Deskling, Contact the developer, Quit Deskling |

`Contact the developer` offers email and Instagram DM. If a browser is your default mail app, it copies the address instead.

### Tidying levels

| Level | What it does |
|---|---|
| Just watch | Walks around and leaves files and icons alone |
| Gather by type | Gathers files by type, such as PDF, Excel and images. Click the picture in the plan window to choose where. Click the same spot again to change the layout: block, a row or column per type, one row, or one column. Each type can have its own spot. Nothing goes into folders |
| Line up icons | Lines up all icons by type. Nothing goes into folders |
| Use my folders | Puts files into matching folders already on your desktop. Makes no new folders |
| Make new folders | Uses your folders, and makes a new one when two or more leftover files share a type |

### Always on top

Deskling normally stays on the desktop and does not cover other windows. Turn on `Always on top` to let it walk over them. Clicks on its body go to Deskling, and clicks outside go to the window below. The setting is kept the next time you start the app.

### Windows auto arrange

Windows auto arrange undoes the positions Deskling sets, so it is turned off when you agree on the first screen. Switch that option off to leave it alone. You can change it later in the right-click menu or the `Desktop theme` window.

### Desktop theme

`Desktop theme` opens a window that stays open while you make changes.

The gray horned theme is applied when you agree and start for the first time. Once you turn it off, it stays off.

`Gray horned theme` applies gray horned folders, the Pretendard font and smooth text together. The font and smooth text can be turned off separately. Photo and video previews have their own switch. `Restore original look`, or uninstalling the app, brings back your earlier settings.

- The theme adds one hidden `desktop.ini` file to each desktop folder. Folders you already customized are left alone. For folders with `.git`, the file is listed in `.git/info/exclude` so it stays out of commits. Turning the theme off removes both.
- With previews off, every folder in File Explorer shows file type icons instead of pictures.
- The font also applies to icon names in File Explorer. If Pretendard is missing, it is installed for the current user only.

### Ask AI to tidy

Describe what you want, such as `Put the files created today into a folder named with today's date`, and AI drafts a plan. Only what you confirm in the plan window is moved.

You can also ask to merge folders, such as `Merge similar folders until 20 are left`. Whole folders go inside other folders, so their files do not mix. Undo them one at a time or all at once in `History`. Folders with open files are not moved. Shortcuts that point inside a merged folder may stop working.

Icon positions work too: `Line up folders first, then files, and put the Recycle Bin at the bottom right`. Icons that do not fit go to other free spots. The last arrangement can be undone in `History`.

| AI | How to connect | Cost |
|---|---|---|
| ChatGPT | Sign in with your subscription | Counts toward your ChatGPT plan |
| Claude | API key | Pay per use |
| Gemini | API key | Pay per use. Free keys also work |

- Connecting an account means you agree to send the information below. Nothing is sent before that.
- Your request, desktop file names, types, created and modified dates, and folder names go to the one company you connected. File contents are not sent.
- Icon types and counts are also sent. A reduced copy of your wallpaper is sent only when the request depends on it.
- Up to 300 files are sent at a time. Shortcuts are left out.
- That company keeps the data under its own terms. Google uses text sent with a free Gemini key to improve its products.
- Sign-in details and API keys are stored encrypted on this PC. `Disconnect` deletes them.

### Identical files

`Check once a day` finds files with the same size and contents and tells you. Only the copies you approve go to the Recycle Bin. It is off by default.

- Only files placed directly on the desktop are sent there. Files inside folders are used for comparison only.
- Files created or edited within the last day are not sent.
- Files are compared on your PC only.

## Try it with sample files

Watch Deskling move sample files and put them back. Run this in the source folder.

```powershell
python app/practice.py
$env:TECHNYONG_DESK = "$PWD\practice\desk"; & "$env:LOCALAPPDATA\Deskling\Deskling.exe"
```

## Build it yourself

You need Node.js, Rust and the Visual Studio C++ build tools.

```powershell
npm install
npx tauri build
```

## Copyright

© 2027 Prof. Sungchan Ko, Department of Industrial Design, Seoul National University of Science and Technology

The Pretendard font is licensed under the [SIL Open Font License 1.1](app/fonts/LICENSE.txt).
