const PAUSES_MS = [1_000, 4_000, 10_000];
const ATTEMPT_MS = 30_000;

const temporary = (status) => status === 429 || status >= 500;

export async function download(url, pausesMs = PAUSES_MS) {
  for (let attempt = 0; ; attempt += 1) {
    const last = attempt === pausesMs.length;
    let refusal;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(ATTEMPT_MS) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      if (last || !temporary(response.status)) refusal = new Error(`${url} answered ${response.status}.`);
    } catch (error) {
      if (last) throw new Error(`${url} could not be downloaded in ${attempt + 1} attempts.`, { cause: error });
    }
    if (refusal) throw refusal;
    await new Promise((resolve) => setTimeout(resolve, pausesMs[attempt]));
  }
}
