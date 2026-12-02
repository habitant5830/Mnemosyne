# Mnemosyne — Source and Build Instructions

## Build Environment

The build was developed and tested on Debian GNU/Linux 13.

## Requirements

- Python 3
- 7-Zip (`7z`)
- Bash

No Node.js, npm, external JavaScript packages, or build frameworks are required.

## Install Build Tools

    sudo apt install python3 p7zip

## Build Instructions

1. Download or clone the source repository.
2. Open a terminal in the Mnemosyne directory.
3. Run:

   chmod +x build.sh
   ./build.sh

The generated XPI is saved in `dist/`, under a directory named after the version in `manifest.json`.

For version `0.1.0`:

    dist/0.1.0/Mnemosyne-0.1.0.xpi

## Build Process

The build script uses Python 3 to read the version from `manifest.json`, and 7-Zip to package the extension files into an XPI archive. It then verifies the archive.

## Source Files

The source package includes:

- `manifest.json`
- `background.js`
- `content.js`
- `storage.js`
- `popup/`
- `icons/`
- `build.sh`
- `LICENSE`
- `.gitignore`
- `README.md`

The JavaScript, HTML, CSS, and SVG files are provided as readable source files. They are not transpiled, concatenated, or minified.

No external runtime libraries or dependencies are required.
