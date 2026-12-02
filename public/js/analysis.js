/**
 * Soil photo analysis. Pure functions with no browser or network dependency.
 *
 * This is a colour-and-texture rule set, not a trained model and not a lab test.
 * It rests on three field observations:
 *   - darker soil usually holds more organic matter
 *   - pale, washed-out surfaces often mean erosion or salt crust
 *   - dark thin lines on lighter ground are often drying cracks
 *
 * The numbers in SETTINGS are starting guesses. Photograph samples whose
 * condition you know, then adjust them until the verdicts match.
 */

export const SETTINGS = Object.freeze({
  healthyFrom: 65,     // score at or above this: healthy
  vergeFrom: 40,       // score at or above this: on the verge; below: degraded
  darkestSoil: 0.22,   // soil brightness that counts as fully dark
  palestSoil: 0.62,    // soil brightness that counts as fully pale
  paleFullAt: 0.6,     // share of pale pixels giving the full paleness penalty
  crackFullAt: 0.12,   // share of crack pixels giving the full cracking penalty
  crackContrast: 0.12, // how much darker than its surroundings a crack pixel is
  crackMinGround: 0.3, // ground darker than this is ignored: clod shadows are not cracks
  weightDark: 0.55,
  weightPale: 0.25,
  weightCrack: 0.2,
  plantBonusMax: 15,
  plantBonusRate: 40,
  minSoilShare: 0.25,  // below this the photo is rejected as "not enough soil"
  minDetail: 0.012,    // brightness spread below this means a blank surface
  minBrightness: 0.05,
  maxBrightness: 0.93,
  greySaturation: 0.05 // bright soil less saturated than this is paper or a wall
});

export const VERDICTS = Object.freeze({
  healthy: 'Soil is healthy',
  verge: 'Soil is on the verge of degrading',
  degraded: 'Soil is degraded'
});

const PixelClass = Object.freeze({ OTHER: 0, SOIL: 1, PLANT: 2 });

const clamp01 = (value) => Math.max(0, Math.min(1, value));

function hueAndSaturation(r, g, b) {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  const saturation = max === 0 ? 0 : delta / max;
  if (delta === 0) return { hue: 0, saturation };

  let sector;
  if (max === r) sector = (g - b) / delta;
  else if (max === g) sector = (b - r) / delta + 2;
  else sector = (r - g) / delta + 4;
  return { hue: (sector * 60 + 360) % 360, saturation };
}

function classifyPixel(r, g, b, luminance, hue, saturation) {
  const isPlant = hue >= 65 && hue <= 170 && saturation > 0.15 && g > r * 1.05 && g > b * 1.1;
  if (isPlant) return PixelClass.PLANT;
  const isSkyOrWater = b > r * 1.1 && b > g * 1.02 && luminance > 0.35;
  if (isSkyOrWater) return PixelClass.OTHER;
  const isEarthTone = hue <= 65 || hue >= 340 || saturation < 0.12;
  return isEarthTone ? PixelClass.SOIL : PixelClass.OTHER;
}

/** Labels every pixel and gathers the whole-photo statistics. */
function surveyPhoto({ data, width, height }) {
  const pixelCount = width * height;
  const luminance = new Float32Array(pixelCount);
  const classes = new Uint8Array(pixelCount);
  let soilCount = 0;
  let plantCount = 0;
  let soilSaturation = 0;
  let sum = 0;
  let sumOfSquares = 0;

  for (let i = 0; i < pixelCount; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const { hue, saturation } = hueAndSaturation(r, g, b);
    const pixelClass = classifyPixel(r, g, b, lum, hue, saturation);

    luminance[i] = lum;
    classes[i] = pixelClass;
    sum += lum;
    sumOfSquares += lum * lum;
    if (pixelClass === PixelClass.PLANT) plantCount++;
    if (pixelClass === PixelClass.SOIL) {
      soilCount++;
      soilSaturation += saturation;
    }
  }

  const brightness = sum / pixelCount;
  return {
    width,
    height,
    luminance,
    classes,
    soilCount,
    brightness,
    detail: Math.sqrt(Math.max(0, sumOfSquares / pixelCount - brightness * brightness)),
    soilShare: soilCount / pixelCount,
    plantShare: plantCount / pixelCount,
    meanSoilSaturation: soilCount ? soilSaturation / soilCount : 0
  };
}

/** Returns a message telling the user how to retake the photo, or null if usable. */
function findPhotoProblem(survey) {
  const { brightness, detail, soilShare, meanSoilSaturation } = survey;
  if (brightness < SETTINGS.minBrightness) return 'The photo is too dark. Try again in better light.';
  if (brightness > SETTINGS.maxBrightness) return 'The photo is too bright. Avoid direct glare and try again.';
  if (detail < SETTINGS.minDetail) return 'No surface detail found. Move closer to the soil and hold the phone still.';
  if (soilShare < SETTINGS.minSoilShare) return 'Not enough bare soil in the frame. Point the camera straight down at the ground.';
  if (meanSoilSaturation < SETTINGS.greySaturation && brightness > 0.5) {
    return 'This looks like a white or grey surface, not soil. Point the camera at the ground.';
  }
  return null;
}

/** Summed-area table: gives the mean of any rectangle in constant time. */
function createLocalMean(luminance, width, height) {
  const stride = width + 1;
  const table = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += luminance[y * width + x];
      table[(y + 1) * stride + x + 1] = table[y * stride + x + 1] + rowSum;
    }
  }
  return (x, y, radius) => {
    const x0 = Math.max(0, x - radius);
    const x1 = Math.min(width, x + radius + 1);
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    const total = table[y1 * stride + x1] - table[y0 * stride + x1]
      - table[y1 * stride + x0] + table[y0 * stride + x0];
    return total / ((x1 - x0) * (y1 - y0));
  };
}

function measureSoil({ width, height, luminance, classes, soilCount }) {
  const localMean = createLocalMean(luminance, width, height);
  const radius = Math.max(3, Math.round(Math.max(width, height) / 40));
  const soilLuminance = new Float32Array(soilCount);
  let filled = 0;
  let paleCount = 0;
  let crackCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (classes[i] !== PixelClass.SOIL) continue;
      const lum = luminance[i];
      soilLuminance[filled++] = lum;
      if (lum > SETTINGS.palestSoil) paleCount++;
      const ground = localMean(x, y, radius);
      if (ground > SETTINGS.crackMinGround && lum < ground - SETTINGS.crackContrast) crackCount++;
    }
  }

  soilLuminance.sort();
  return {
    medianLuminance: soilLuminance[soilCount >> 1],
    paleShare: paleCount / soilCount,
    crackShare: crackCount / soilCount
  };
}

export function levelForScore(score) {
  if (score >= SETTINGS.healthyFrom) return 'healthy';
  if (score >= SETTINGS.vergeFrom) return 'verge';
  return 'degraded';
}

function gradeSoil({ medianLuminance, paleShare, crackShare }, plantShare) {
  const { darkestSoil, palestSoil } = SETTINGS;
  const darkness = clamp01((palestSoil - medianLuminance) / (palestSoil - darkestSoil));
  const paleness = clamp01(paleShare / SETTINGS.paleFullAt);
  const cracking = clamp01(crackShare / SETTINGS.crackFullAt);
  const plantBonus = Math.min(SETTINGS.plantBonusMax, plantShare * SETTINGS.plantBonusRate);
  const soilScore = SETTINGS.weightDark * darkness
    + SETTINGS.weightPale * (1 - paleness)
    + SETTINGS.weightCrack * (1 - cracking);
  const score = Math.round(Math.min(100, 100 * soilScore + plantBonus));
  const level = levelForScore(score);

  return {
    ok: true,
    level,
    verdict: VERDICTS[level],
    score,
    metrics: {
      darkness: Math.round(darkness * 100),
      plants: Math.round(plantShare * 100),
      paleness: Math.round(paleness * 100),
      cracking: Math.round(cracking * 100)
    }
  };
}

/**
 * @param {{data: ArrayLike<number>, width: number, height: number}} image RGBA pixels
 * @returns {{ok: false, reason: string}
 *   | {ok: true, level: string, verdict: string, score: number, metrics: object}}
 */
export function analyzeSoil(image) {
  const survey = surveyPhoto(image);
  const problem = findPhotoProblem(survey);
  if (problem) return { ok: false, reason: problem };
  return gradeSoil(measureSoil(survey), survey.plantShare);
}
