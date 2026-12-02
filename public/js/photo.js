const VIEWFINDER_RATIO = 4 / 3;
const JPEG_QUALITY = 0.82;
const PHOTO_EDGE = 1000;   // used for display and the online AI
const ANALYSIS_EDGE = 320; // used for the on-phone analysis
const ARCHIVE_EDGE = 480;  // keeps 50 saved records inside browser storage limits

function drawToCanvas(source, sourceRect, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(sourceRect.width, sourceRect.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceRect.width * scale));
  canvas.height = Math.max(1, Math.round(sourceRect.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(
    source,
    sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height,
    0, 0, canvas.width, canvas.height
  );
  return { canvas, context };
}

const toJpeg = (canvas) => canvas.toDataURL('image/jpeg', JPEG_QUALITY);

/** The part of a video frame the viewfinder shows: a centred 4:3 crop, then the zoom. */
export function viewfinderCrop(videoWidth, videoHeight, zoom = 1) {
  const wide = videoWidth / videoHeight > VIEWFINDER_RATIO;
  const croppedWidth = wide ? videoHeight * VIEWFINDER_RATIO : videoWidth;
  const croppedHeight = wide ? videoHeight : videoWidth / VIEWFINDER_RATIO;
  const factor = Math.max(1, zoom);
  const width = croppedWidth / factor;
  const height = croppedHeight / factor;
  return { x: (videoWidth - width) / 2, y: (videoHeight - height) / 2, width, height };
}

export function captureFrame(video, zoom) {
  const crop = viewfinderCrop(video.videoWidth, video.videoHeight, zoom);
  return toJpeg(drawToCanvas(video, crop, PHOTO_EDGE).canvas);
}

/** Uses load events, because image.decode() can hang forever on a page that isn't being drawn. */
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('That image could not be opened'));
    image.src = url;
  });
}

const wholeImage = (image) => ({ x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight });

/** Reads a picked file. An <img> is used because it applies the phone's photo rotation. */
export async function readFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    return {
      url: toJpeg(drawToCanvas(image, wholeImage(image), PHOTO_EDGE).canvas),
      width: image.naturalWidth,
      height: image.naturalHeight
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readPixels(photoUrl) {
  const image = await loadImage(photoUrl);
  const { canvas, context } = drawToCanvas(image, wholeImage(image), ANALYSIS_EDGE);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

export async function shrinkForArchive(photoUrl) {
  const image = await loadImage(photoUrl);
  return toJpeg(drawToCanvas(image, wholeImage(image), ARCHIVE_EDGE).canvas);
}
