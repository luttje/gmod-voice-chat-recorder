const { OpusEncoder } = require('@discordjs/opus')

// 20ms of 16-bit mono PCM at 24kHz, used until a real frame has been decoded
const DEFAULT_FRAME_BYTES = 480 * 2

// Upper bound on silence frames inserted for a single gap (50 * 20ms = 1s)
const MAX_LOST_FRAMES = 50

// Utility function to get a new Opus encoder instance
const getEncoder = () => new OpusEncoder(24000, 1)

// Decodes Opus frames and handles lost frames
const decodeOpusFrames = (buf, encoderState, id64) => {
  let readPos = 0
  const frames = []

  while (readPos < buf.length - 4) {
    const len = buf.readUInt16LE(readPos)
    readPos += 2

    const seq = buf.readUInt16LE(readPos)
    readPos += 2

    // Distance from the expected sequence number, modulo the 16-bit wraparound
    const gap = encoderState.seq === undefined ? 0 : (seq - encoderState.seq) & 0xFFFF

    if (encoderState.seq === undefined || gap >= 0x8000) {
      // First packet, or one from before the expected sequence: start over
      encoderState.encoder = getEncoder()
    } else if (gap > 0) {
      // @discordjs/opus exposes no PLC/FEC decoding, so fill lost frames with silence
      const lostFrames = Math.min(gap, MAX_LOST_FRAMES)
      const frameBytes = encoderState.frameBytes || DEFAULT_FRAME_BYTES

      for (let i = 0; i < lostFrames; i++) {
        frames.push(Buffer.alloc(frameBytes))
      }
    }

    encoderState.seq = (seq + 1) & 0xFFFF

    if (len <= 0 || seq < 0 || readPos + len > buf.length) {
      console.error(`Invalid packet LEN: ${len}, SEQ: ${seq}`)

      return
    }

    const data = buf.slice(readPos, readPos + len)
    readPos += len

    const decodedFrame = encoderState.encoder.decode(data)
    encoderState.frameBytes = decodedFrame.length
    frames.push(decodedFrame)
  }

  const decompressedData = Buffer.concat(frames)
  encoderState.stream.write(decompressedData)
}

module.exports = {
  getEncoder,
  decodeOpusFrames
}
