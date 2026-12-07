# Zari Studio benchmark and model selection

## Offline results

The 36-case dataset includes 32 classifiable room photographs, one tightly cropped and uncertain interior, and three unrelated controls. The manifest records source, author, licence, visible reference attributes and an independent-from-model visual brief for each photograph. It includes Indian homes, a service apartment, heritage interiors and budget-to-luxury hospitality settings. Hotel and palace interiors provide secondary tests, with additional consented current Indian homes needed to test performance across real income and housing segments. The labels were assigned by direct visual review before running any target model. A separate human interior-design reviewer has yet to approve the reference labels or grade suitability.

The offline run inspected all 36 licensed thumbnails, checked invalid JPEG rejection and ranked against actual ZARI product records. It used the photo-based reference profiles in place of inference.

| Offline check | Result |
| --- | ---: |
| Classifiable rooms with two eligible rugs using current live catalogue fulfilment | 0 of 32 |
| Same rooms with two candidate rugs when made-to-order status is simulated, open technique | 32 of 32 |
| Two candidates with simulated availability, hand-tufted only | 28 of 32 |
| Two candidates with simulated availability, hand-knotted only | 28 of 32 |
| Verified technique and catalogue ID, link, image and price checks | All returned rugs passed |
| Exact furniture-colour agreement, global pixel palette | 6 of 28 |
| Exact furniture-colour agreement, central crop pixel palette | 3 of 28 |
| Per-room ranking time for all three choices, P50 / P95 | 0.19 ms / 0.39 ms |

The offline JPEG round-trip produced 36 valid JPEGs at each requested edge. The median sizes were 21,840, 37,921, 43,353 and 43,353 bytes for 384, 512, 768 and 1024 px. Source thumbnails prevented exact edge sizes in many cases. These are processing checks. Image-recognition comparisons at those sizes require the live run with the originals.

The region heuristic and global palette both performed poorly as furniture colour proxies. The production path therefore uses the vision result for furniture and surface colours, with LAB calculations on the controlled colours for matching. Photo palette extraction stays in catalogue tooling, where the rug generally fills the photograph and a merchandiser can correct it.

The ranker can produce candidates under simulated eligibility. Subjective suitability, model accuracy, hallucination rates and production latency require live inference and separate review. The target measurements remain open. The local Wrangler OAuth session was expired, so no live Workers AI calls or production Turnstile validation were performed.

## Model comparison

| Workers AI model | Input and output | Candidate setting | Attribute accuracy / JSON | Recommendation quality | Measured latency | Estimated neurons | Analyses at 8,000/day |
| --- | --- | --- | --- | --- | --- | ---: | ---: |
| Clef Flash, `@cf/cloudflare/clef-flash` | Embedded image data URI and typed choices, structured answers and token usage | 768 px, compact prompts | Pending | Pending human review | Pending | 9 | 888 |
| Moondream 3.1, `@cf/moondream/moondream3.1-9B-A2B` | Query with data URI and question, `answer` and usage metrics | 768 px, compact prompt, reasoning off | Pending | Pending human review | Pending | 64 | 125 |
| Meta Llama 3.2 Vision, `@cf/meta/llama-3.2-11b-vision-instruct` | Multimodal messages with image data URI, text plus usage where returned | 768 px, compact prompt | Pending | Pending human review | Pending | 26 | 307 |
| Google Gemma 4, `@cf/google/gemma-4-26b-a4b-it` | Multimodal messages with image data URI, JSON mode, text plus usage | 768 px, compact prompt, thinking off | Pending | Pending human review | Pending | 21 | 380 |
| LLaVA, `@cf/llava-hf/llava-1.5-7b-hf` | Deprecated 20 November 2026 | Excluded | — | — | — | — | — |

Clef Flash is the provisional default. It is a 9B vision decision model that returns typed answers and option probabilities in a single call. Its schema fits the controlled room vocabulary, so Studio can map weak evidence to unknown and avoids paying for generated output tokens. The adapter captures the clearest visible accent first. Moondream's smaller active footprint makes it a useful comparator, even though its published input and output rates make this scenario more expensive. Keep the smallest practical adapter that passes the quality gates. [Clef Flash model and image billing](https://developers.cloudflare.com/workers-ai/models/clef-flash/), [Moondream model and schema](https://developers.cloudflare.com/workers-ai/models/moondream3.1-9B-A2B/), [Llama Vision model and terms](https://developers.cloudflare.com/workers-ai/models/llama-3.2-11b-vision-instruct/), [Gemma model and schema](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/), [Cloudflare model deprecations](https://developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/)

At an assumed 2,400 input tokens, Clef Flash costs about 9 neurons after rounding up, or USD 0.0000912 at published token rates. That is about 888 analyses at the 8,000-neuron Studio budget and 1,111 at the full 10,000-neuron account allowance. The estimate includes the typed questions and image tokens and is provisional. Cloudflare documents 32×32 image patches, plus three image markers and a 1,024-token per-image cap. The other estimates assume 1,600 input tokens for Moondream and Gemma, 2,800 for Llama and 220 output tokens per call. Actual free spend is USD 0 within the allowance on Workers Free. Without telemetry, the 24-neuron Clef Flash reserve permits 333 attempts under Studio's default budget. Cached refinements use zero neurons. [Cloudflare Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)

The pilot allowlist uses Cloudflare-hosted image-capable models with published zero data retention and no documented paid-plan requirement. Clef Flash is Apache 2.0 licensed. Moondream's licence permits a narrow application such as rug styling. Llama requires the account owner to accept the Meta licence and acceptable use policy through Cloudflare's documented initial `agree` request. Gemma has its published model terms. Qwen 3.8 27B and Mistral Small 3.1 24B are available vision alternatives with larger models. Text-only models and fixed-label image classifiers cannot produce the requested room profile. [Cloudflare model catalogue](https://developers.cloudflare.com/workers-ai/models/), [Clef Flash licence](https://huggingface.co/Cloudflare/clef-flash/blob/main/LICENSE), [Moondream licence](https://moondream.ai/licenses/model/1.0), [Gemma terms](https://gemma.ai/resources/terms/)

## Re-run and qualify for launch

```sh
node scripts/studio/enrich.mjs
node scripts/studio/benchmark.mjs
```

The offline runner uses licensed thumbnails and writes `.studio-work/benchmark/offline-report.json`. Use `--catalogue` with a saved copy of the catalogue for a like-for-like comparison. Catalogue enquiries are simulated only in the run’s explicit candidate-coverage section. The runner fetches Wikimedia assets on demand and caches them locally. If the source rate-limits requests, rerun after the limit resets. Preserve the manifest's attributions when sharing images or derived contact sheets.

For live calls, set `CLOUDFLARE_ACCOUNT_ID` and a scoped `CLOUDFLARE_API_TOKEN` in the shell, using an account confirmed to be on Workers Free. Set `STUDIO_BENCH_NEURONS` to the part of the daily budget you can use on that day, 2,000 by default. The CLI reserves before calls, checkpoints results, stops at its estimated allowance and resumes by model, resolution, prompt and photo hash. Use the same directory for a resumed run. Benchmark and production both consume the account allowance.

```sh
node scripts/studio/benchmark.mjs --live \
  --model @cf/cloudflare/clef-flash --resolution 768 --prompt compact

node scripts/studio/benchmark.mjs --live \
  --model @cf/cloudflare/clef-flash \
  --model @cf/moondream/moondream3.1-9B-A2B \
  --model @cf/google/gemma-4-26b-a4b-it \
  --model @cf/meta/llama-3.2-11b-vision-instruct \
  --resolution 384 --resolution 512 --resolution 768 --resolution 1024 \
  --prompt compact --prompt full
```

Use the higher-resolution originals for live comparisons. The runner records the actual edge and does not upscale small originals. Run only candidate cells needed for selection and spread a full matrix across UTC days. For an API-to-browser latency measurement, use the staging Worker and record browser submission to rendered recommendations separately from the REST inference timing.

Have a second reviewer check the reference labels and review each presented rug against that photograph without seeing model labels or internal scores. Mark a choice suitable when room, colour harmony, furnishings, pattern and contrast work together. Note invented room details and ground-truth disagreements explicitly. A model passes at 95% valid schemas, 90% correct on clearly visible room type and main furniture colour, 100% verified catalogue identity/price and craftsmanship, and at least two independently suitable results in 85% of test rooms. Check median full journey latency against five seconds and per-analysis cost against 30 neurons. Count distinct suitable SKUs. When supplied, the benchmark's `--ratings` input is a JSON array of entries shaped as follows.

```json
[
  {
    "id": "17731122",
    "model": "@cf/cloudflare/clef-flash",
    "resolution": 768,
    "prompt": "compact",
    "reviewer": "Stylist initials",
    "suitable_skus": []
  }
]
```

Extend [rooms.json](../../scripts/studio/rooms.json) toward 100 cases using consented modern NCR flats, independent homes and villas at different price points. Include Indian flooring, textiles and seating with floor and furniture visibility confirmed before inference.
