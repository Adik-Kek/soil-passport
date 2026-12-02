const CLASS_BY_TYPE = { system: 'system-message', error: 'error-message', analysis: 'analysis-text' };

export function createTerminal(output, statusLabel) {
  const cursor = document.createElement('span');
  cursor.className = 'cursor';
  cursor.textContent = '_';
  output.append(cursor);

  function addLine(text, type) {
    const line = document.createElement('p');
    line.className = CLASS_BY_TYPE[type];
    line.textContent = text;
    cursor.before(line);
    output.scrollTop = output.scrollHeight;
  }

  return {
    print: (text, type = 'system') => addLine(text, type),
    setStatus: (text) => { statusLabel.textContent = text; },
    reset(lines) {
      output.replaceChildren(cursor);
      lines.forEach((text) => addLine(text, 'system'));
    }
  };
}
