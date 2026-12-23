export async function api(method, url, body, opts = {}) {
  let res;
  try {
    res = await fetch(url, {
      method, credentials: 'same-origin', keepalive: opts.keepalive,
      headers: { 'X-LinkConnect': '1', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  } catch { throw Object.assign(new Error("Can't reach the server. Check your connection."), { code: 'offline' }); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error?.message ?? 'Something went wrong. Try again.'), { code: data?.error?.code, status: res.status });
  return data;
}

export const upload = (url, file, type, onprogress) => new Promise((ok, fail) => {
  const x = new XMLHttpRequest();
  x.open('PUT', url);
  x.setRequestHeader('Content-Type', type);
  x.upload.onprogress = (e) => e.lengthComputable && onprogress(e.loaded / e.total);
  x.onload = () => (x.status < 300 ? ok() : fail(new Error('The upload was refused. Try again.')));
  x.onerror = () => fail(new Error('The upload was interrupted. Try again.'));
  x.send(file);
});
