/**
 * Turns a photo into 512 numbers describing what it looks like, using MobileNet,
 * a pretrained image network. The same code runs in the app and in the training
 * tool, so both always see a photo the same way.
 */
const INPUT_SIZE = 224;
const FEATURE_LAYER = 'conv_pw_13_relu';

/** Keeps the network up to the layer that describes a photo, before its own 1000-class guess. */
export function toEmbedder(tf, network) {
  return tf.model({ inputs: network.inputs, outputs: network.getLayer(FEATURE_LAYER).output });
}

/** @param {{data: ArrayLike<number>, width: number, height: number}} image RGBA pixels */
export function embedImage(tf, embedder, { data, width, height }) {
  return tf.tidy(() => {
    const rgb = new Float32Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      rgb[i * 3] = data[i * 4];
      rgb[i * 3 + 1] = data[i * 4 + 1];
      rgb[i * 3 + 2] = data[i * 4 + 2];
    }
    // Centre square, as the network expects, scaled to the -1..1 range it was trained on.
    const side = Math.min(width, height);
    const box = [[
      (height - side) / 2 / height,
      (width - side) / 2 / width,
      (height + side) / 2 / height,
      (width + side) / 2 / width
    ]];
    const batch = tf.tensor3d(rgb, [height, width, 3]).expandDims(0);
    const input = tf.image.cropAndResize(batch, box, [0], [INPUT_SIZE, INPUT_SIZE]).div(127.5).sub(1);
    return Array.from(embedder.predict(input).mean([1, 2]).dataSync());
  });
}
