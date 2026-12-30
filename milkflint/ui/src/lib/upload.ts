import { getSessionId } from '@/lib/ubus';

/** Check the size that cgi-io read back from the file on the router. */
export function confirmedSize(reply: unknown, bytes: number): boolean {
  return bytes > 0 && typeof reply === 'object' && reply !== null && 'size' in reply && reply.size === bytes;
}

/** Upload a file to `path` on the router through cgi-io (as LuCI does), reporting progress 0..1. The ACL has to allow the path. */
export function uploadFile(
  path: string,
  file: File,
  onProgress: (fraction: number) => void,
  options?: { requireSize: boolean },
): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('sessionid', getSessionId());
    form.append('filename', path);
    form.append('filemode', '0600');
    form.append('filedata', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/cgi-bin/cgi-upload');
    xhr.timeout = 120_000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(`Upload failed (${String(xhr.status)}).`));
        return;
      }
      if (options?.requireSize === true || xhr.responseText.trim() !== '') {
        try {
          const reply: unknown = JSON.parse(xhr.responseText);
          if (typeof reply === 'object' && reply !== null && 'failure' in reply) {
            const message =
              'message' in reply && typeof reply.message === 'string' ? reply.message : 'The router rejected the upload.';
            reject(new Error(message));
            return;
          }
          if (options?.requireSize === true && !confirmedSize(reply, file.size)) {
            reject(new Error('The router did not confirm the full upload. Try again.'));
            return;
          }
        } catch {
          reject(new Error('The router returned an invalid response to the upload.'));
          return;
        }
      }
      resolve();
    };
    xhr.onerror = () => {
      reject(new Error('Upload failed: the router stopped responding.'));
    };
    xhr.ontimeout = () => {
      reject(new Error('Upload timed out before the router finished receiving the file.'));
    };
    xhr.onabort = () => {
      reject(new Error('Upload was canceled.'));
    };
    xhr.send(form);
  });
}
