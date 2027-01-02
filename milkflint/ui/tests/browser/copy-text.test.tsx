import { afterEach, expect, test, vi } from 'vitest';
import { tryCopy } from '@/lib/copy-text';

const text = '  one\ntwo  ';

afterEach(() => {
  vi.restoreAllMocks();
});

test('the clipboard gets the exact text and can refuse it', async () => {
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValueOnce().mockRejectedValueOnce(new Error());
  expect(await tryCopy(text)).toBe(true);
  expect(await tryCopy(text)).toBe(false);
  expect(write.mock.calls).toEqual([[text], [text]]);
});

test.each([true, false])('on plain http, copy says %s before the tap is over', async (copied) => {
  vi.spyOn(window, 'isSecureContext', 'get').mockReturnValue(false);
  const button = document.createElement('button');
  document.body.append(button);
  button.focus();
  try {
    let selected: string | undefined;
    const copy = vi.spyOn(document, 'execCommand').mockImplementation(() => {
      const field = document.querySelector('textarea');
      selected = field?.value.slice(field.selectionStart, field.selectionEnd);
      return copied;
    });
    const result = tryCopy(text);
    expect(copy).toHaveBeenCalledWith('copy');
    expect(selected).toBe(text);
    expect(await result).toBe(copied);
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  } finally {
    button.remove();
  }
});
