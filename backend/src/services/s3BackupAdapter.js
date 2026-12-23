const crypto = require('crypto');

function getS3BackupConfig() {
  const bucket = String(process.env.S3_BACKUP_BUCKET || process.env.BACKUP_S3_BUCKET || '').trim();
  const region = String(process.env.S3_BACKUP_REGION || process.env.AWS_REGION || 'ap-south-1').trim();
  const accessKeyId = String(process.env.S3_BACKUP_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(
    process.env.S3_BACKUP_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || ''
  ).trim();
  const endpoint = String(process.env.S3_BACKUP_ENDPOINT || '').trim().replace(/\/+$/, '');
  const prefix = String(process.env.S3_BACKUP_PREFIX || 'gymos-backups/')
    .trim()
    .replace(/^\/+/, '');

  const missingVars = [];
  if (!bucket) missingVars.push('S3_BACKUP_BUCKET');
  if (!accessKeyId) missingVars.push('S3_BACKUP_ACCESS_KEY_ID');
  if (!secretAccessKey) missingVars.push('S3_BACKUP_SECRET_ACCESS_KEY');

  return {
    configured: missingVars.length === 0,
    bucket,
    region,
    endpoint,
    prefix: prefix && !prefix.endsWith('/') ? `${prefix}/` : prefix,
    accessKeyId,
    secretAccessKey,
    missingVars,
  };
}

function hmacSha256(key, data, encoding) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest(encoding);
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeS3Path(key) {
  return String(key)
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function buildTargetUrl(cfg, key) {
  const encodedKey = encodeS3Path(key);
  if (cfg.endpoint) {
    return new URL(`${cfg.endpoint}/${cfg.bucket}/${encodedKey}`);
  }
  return new URL(`https://${cfg.bucket}.s3.${cfg.region}.amazonaws.com/${encodedKey}`);
}

function signS3Request({ method, url, region, accessKeyId, secretAccessKey, payloadHash, extraHeaders = {} }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const headers = {
    host: url.host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    ...extraHeaders,
  };

  const sortedKeys = Object.keys(headers)
    .map((k) => k.toLowerCase())
    .sort();
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    lowerHeaders[k.toLowerCase()] = String(v).trim();
  }

  const canonicalHeaders = sortedKeys.map((k) => `${k}:${lowerHeaders[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalRequest = [
    method.toUpperCase(),
    url.pathname,
    url.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign, 'hex');

  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

async function uploadEncryptedArchive({ key, buffer, sha256Checksum }) {
  const cfg = getS3BackupConfig();
  if (!cfg.configured) {
    throw new Error(`Durable S3 backup storage is not configured (missing: ${cfg.missingVars.join(', ')}).`);
  }

  const url = buildTargetUrl(cfg, key);
  const payloadHash = sha256Hex(buffer);
  const putHeaders = signS3Request({
    method: 'PUT',
    url,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash,
    extraHeaders: {
      'content-type': 'application/octet-stream',
      'content-length': String(buffer.length),
      'x-amz-meta-sha256': sha256Checksum,
    },
  });

  const putRes = await fetch(url.toString(), {
    method: 'PUT',
    headers: putHeaders,
    body: buffer,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => '');
    throw new Error(`S3 backup upload failed (${putRes.status}): ${errText.slice(0, 200)}`);
  }

  // Verify uploaded object exists and matches byte length
  const headHeaders = signS3Request({
    method: 'HEAD',
    url,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash: sha256Hex(''),
  });
  const headRes = await fetch(url.toString(), {
    method: 'HEAD',
    headers: headHeaders,
  });
  if (!headRes.ok) {
    throw new Error(`S3 upload verification failed (${headRes.status}).`);
  }
  const remoteSize = Number(headRes.headers.get('content-length') || 0);
  if (remoteSize > 0 && remoteSize !== buffer.length) {
    throw new Error(`S3 upload size mismatch: expected ${buffer.length} bytes, got ${remoteSize} bytes.`);
  }

  return {
    bucket: cfg.bucket,
    key,
    etag: headRes.headers.get('etag') || putRes.headers.get('etag') || '',
    sizeBytes: buffer.length,
  };
}

async function downloadEncryptedArchive({ key }) {
  const cfg = getS3BackupConfig();
  if (!cfg.configured) {
    throw new Error(`Durable S3 backup storage is not configured (missing: ${cfg.missingVars.join(', ')}).`);
  }
  const url = buildTargetUrl(cfg, key);
  const headers = signS3Request({
    method: 'GET',
    url,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash: sha256Hex(''),
  });
  const res = await fetch(url.toString(), { method: 'GET', headers });
  if (!res.ok) {
    throw new Error(`S3 backup download failed (${res.status}).`);
  }
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

async function deleteEncryptedArchive({ key }) {
  const cfg = getS3BackupConfig();
  if (!cfg.configured) {
    return { deleted: false, reason: 'STORAGE_NOT_CONFIGURED' };
  }
  const url = buildTargetUrl(cfg, key);
  const headers = signS3Request({
    method: 'DELETE',
    url,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash: sha256Hex(''),
  });
  const res = await fetch(url.toString(), { method: 'DELETE', headers });
  if (!res.ok && res.status !== 404) {
    throw new Error(`S3 object delete failed (${res.status}).`);
  }
  return { deleted: true, status: res.status };
}

module.exports = {
  getS3BackupConfig,
  uploadEncryptedArchive,
  downloadEncryptedArchive,
  deleteEncryptedArchive,
};
