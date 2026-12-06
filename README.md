# Liquid PDF

Liquid PDF is an offline-first PDF reader for Android, packaged with Capacitor. It keeps the original page view and adds a **Liquid** reading view that reflows selectable PDF text or runs on-device OCR on image-only scans.

## What it does

- Open PDFs from the Android file picker, or try the included three-page guide (its last page is a real image-only scan).
- Render the original PDF with page navigation, direct page jump, zoom, clockwise page rotation, bookmarks, progress memory, and in-document search.
- Reflow text to a single, adjustable reading column with a light or dark reading surface.
- Detect pages without a useful text layer, render them at OCR resolution, improve contrast, and read them locally with Tesseract. The layout pass uses OCR line positions to keep common multi-column pages in reading order and reunite wrapped words and paragraphs.
- Search scanned pages and prepare OCR for a whole document in the background. Completed page text is cached locally, so it is ready the next time.
- Choose bundled English, Bengali, or Hindi OCR models, including English+Bengali and English+Hindi for mixed-language pages.
- Copy or share reflowed page text. Nothing is sent to a server.

The reader does not modify the source PDF. OCR is best-effort: very faint scans, handwriting, unusual typefaces, and complicated layouts can still need a second look. Low-confidence OCR is called out in the reader.

## Build an installable Android APK

You need Node.js 22+, Android Studio with Android SDK 35, and JDK 17. From the repository root:

```sh
npm ci
npm run android:apk
```

The debug APK is written to:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Transfer that APK to an Android phone and open it to install (allow installs from that file manager when Android asks). Or use Android Studio:

```sh
npm run android:sync
npm run android:open
```

Then select **Build → Build APK(s)**. The generated debug APK is suitable for sideloading. Use Android Studio's **Generate Signed Bundle / APK** flow for a release build.

The Android project is a Capacitor wrapper around the same bundled reader UI. PDF rendering, OCR engines, OCR models, and the sample PDF are packaged into the app; using Liquid mode does not need a network connection. The app uses Android's system file picker and does not request broad storage access.

## Run the web/PWA version

```sh
npm ci
npm run dev
```

Vite serves the mobile-first app on port 5173. For a production PWA build:

```sh
npm run build
npm run preview
```

Serve the production build over HTTPS to install it from a supported mobile browser. The generated service worker precaches the reader and OCR models for offline use.

## Development checks

```sh
npm test
npm run sample:generate   # regenerate the built-in PDF guide
npm run icons:generate    # regenerate web icons and Android splash/app icons
npm run build
```

PDF files, reading positions, bookmarks, and extracted page text are stored in the device's local IndexedDB. Removing a document in the library also removes its cached OCR text. Clearing app/browser storage removes the local library.
