// A gateway may emit zeros when streaming usage is unsupported. Preserve each
// reliable counter independently and estimate only the missing side.
export function meterTurn(inputEstimate, chars, input, output) {
  const validIn = Number.isSafeInteger(input) && input > 0
  const validOut = Number.isSafeInteger(output) && output > 0
  return {
    input_tokens: validIn ? input : Math.max(1, inputEstimate),
    output_tokens: validOut ? output : Math.ceil(chars / 4),
    estimated: !validIn || !validOut,
  }
}
