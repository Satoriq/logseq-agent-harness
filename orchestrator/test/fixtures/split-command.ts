/** How OpenAI's tunnel-client splits --mcp.command (parseCommandArgv in its pkg/runtimeconfig/config.go). */
export function splitCommand(line: string): string[] {
  const words: string[] = [];
  let word = '';
  let quote = '';
  let isEscaped = false;
  for (const character of line.trim()) {
    if (isEscaped) {
      word += character;
      isEscaped = false;
    } else if (quote === "'") {
      if (character === "'") quote = '';
      else word += character;
    } else if (character === '\\') isEscaped = true;
    else if (quote === '"') {
      if (character === '"') quote = '';
      else word += character;
    } else if (character === '"' || character === "'") quote = character;
    else if (/\s/.test(character)) {
      if (word) words.push(word);
      word = '';
    } else word += character;
  }
  if (isEscaped || quote) throw new Error('unterminated');
  if (word) words.push(word);
  return words;
}
