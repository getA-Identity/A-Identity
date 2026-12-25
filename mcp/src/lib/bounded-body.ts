/**
 * Reading a fetched document whose address somebody else chose: an agent card at a URL in the
 * request, or the registration file a token's tokenURI names.
 *
 * `response.text()` and `response.json()` hold the whole document in memory before anything can
 * look at its size. fetch also undoes a gzip or br encoding on the way, so neither the length a
 * host states nor the bytes that crossed the network say how much that is: repeated text packs
 * about a thousand to one. Here the decoded bytes are counted as they arrive, and once there are
 * more than the limit the rest is not read.
 */

/**
 * The most a document that describes an agent may decode to, in bytes. The ones this repository
 * publishes are 2 to 20 KB. A file that carries its picture inline can reach hundreds of
 * kilobytes, and it is still read.
 */
export const AGENT_DOCUMENT_MAX_BYTES = 1024 * 1024

export class BodyTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`the document is larger than ${maxBytes} bytes`)
    this.name = 'BodyTooLargeError'
  }
}

/**
 * The text of a response, as `response.text()` gives it (UTF-8, a byte order mark removed), or a
 * BodyTooLargeError once it decodes to more than `maxBytes`. Giving up cancels the body, which
 * closes the connection. Any other failure of the body, the caller's own timeout included, is
 * thrown as it is.
 */
export async function readTextBounded(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.byteLength
    if (size > maxBytes) {
      // Not waited for: the host may never answer the close, and there is nothing to learn from it.
      void reader.cancel().catch(() => {})
      throw new BodyTooLargeError(maxBytes)
    }
    text += decoder.decode(value, { stream: true })
  }
}
