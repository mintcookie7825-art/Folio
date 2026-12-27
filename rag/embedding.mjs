import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { availableParallelism } from 'node:os'
import { Tokenizer } from '@huggingface/tokenizers'
import ort from 'onnxruntime-node'

// E5 uses distinct query and passage prefixes, masked mean pooling and L2 normalization.
export async function loadEncoder(folder) {
  const json = (name) => JSON.parse(readFileSync(join(folder, name + '.json'), 'utf8'))
  const tokenizer = new Tokenizer(json('tokenizer'), json('tokenizer_config'))
  const model = await ort.InferenceSession.create(join(folder, 'model_quantized.onnx'), {
    executionProviders: ['cpu'],
    intraOpNumThreads: Math.min(4, availableParallelism()),
    interOpNumThreads: 1,
    enableCpuMemArena: false,
  })
  return async function encode(texts, query = false) {
    const sequences = texts.map((t) => {
      const ids = tokenizer.encode((query ? 'query: ' : 'passage: ') + t).ids
      if (ids.length > 512) return [...ids.slice(0, 511), ids.at(-1)]
      return ids
    })
    const length = Math.max(...sequences.map((seq) => seq.length))
    const shape = [texts.length, length]
    const ids = new BigInt64Array(length * texts.length).fill(1n)
    const mask = new BigInt64Array(ids.length)
    sequences.forEach((seq, i) => {
      const start = i * length
      ids.set(seq.map(BigInt), start)
      mask.fill(1n, start, start + seq.length)
    })
    const tensor = (data) => new ort.Tensor('int64', data, shape)
    const inputs = {
      input_ids: tensor(ids),
      attention_mask: tensor(mask),
      token_type_ids: tensor(new BigInt64Array(ids.length)),
    }
    const { last_hidden_state: output } = await model.run(inputs)
    const dim = output.dims[2],
      data = output.data
    const vectors = sequences.map((seq, i) => {
      const v = new Float32Array(dim)
      for (let j = 0; j < seq.length; j++) {
        const offset = (i * length + j) * dim
        for (let k = 0; k < dim; k++) v[k] += data[offset + k]
      }
      const norm = Math.hypot(...v) || 1
      for (let k = 0; k < dim; k++) v[k] /= norm
      return v
    })
    output.dispose()
    return vectors
  }
}
