// CPU fallback for browsers without a usable WebGPU adapter.
//
// Vendored from Inkling (https://github.com/zidankazi/inkling, MIT) at commit
// 47d502b2884b457eaf66eab079feabaa169a8df1. Inkling is a tiny learned,
// language-agnostic highlighter; only its CPU inference path is included here.
// The model is capped for the fallback so typing stays responsive.

import weightsUrl from "./model.bin?url";
import { argmax, forwardCPU } from "./cpu";
import { featurize } from "./features";
import { Kind, tokenize } from "./tokenizer";
import { toSpans, type Span } from "./spans";
import { parseWeights, type Weights } from "./weights";

const MAX_CPU_HIGHLIGHT_CHARS = 16_000;

let weightsPromise: Promise<Weights> | null = null;

async function loadWeights(): Promise<Weights> {
  const response = await fetch(weightsUrl);
  if (!response.ok) {
    throw new Error(`Failed to load the fallback highlighter model: ${response.status}`);
  }
  return parseWeights(await response.arrayBuffer());
}

export async function parseWithInkling(code: string): Promise<Span[]> {
  const weights = await (weightsPromise ??= loadWeights());
  const text =
    code.length > MAX_CPU_HIGHLIGHT_CHARS
      ? code.slice(0, MAX_CPU_HIGHLIGHT_CHARS)
      : code;

  const tokens = tokenize(text);
  if (tokens.count === 0) return [];
  const features = featurize(text, tokens, weights.config.hash_buckets);
  const labels = argmax(forwardCPU(weights, features), weights.config.labels);
  for (let i = 0; i < tokens.count; i++) {
    if (tokens.kind[i] === Kind.Newline) labels[i] = 0;
  }
  return toSpans(tokens, labels);
}
