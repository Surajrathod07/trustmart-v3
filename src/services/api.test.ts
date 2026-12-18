import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiUrl } from './api.ts';

test('resolveApiUrl preserves same-origin relative paths when VITE_API_BASE_URL is empty', () => {
  assert.equal(resolveApiUrl('/api/health', ''), '/api/health');
  assert.equal(resolveApiUrl('/api/auth/login', '   '), '/api/auth/login');
});

test('resolveApiUrl strips trailing slashes and builds exact cross-origin Render URLs', () => {
  assert.equal(
    resolveApiUrl('/api/auth/login', 'https://trustmart-v3-api.onrender.com'),
    'https://trustmart-v3-api.onrender.com/api/auth/login'
  );
  assert.equal(
    resolveApiUrl('/api/customer/puf/challenge/start', 'https://trustmart-v3-api.onrender.com///'),
    'https://trustmart-v3-api.onrender.com/api/customer/puf/challenge/start'
  );
  assert.equal(
    resolveApiUrl('api/health', 'https://trustmart-v3-api.onrender.com/'),
    'https://trustmart-v3-api.onrender.com/api/health'
  );
});

test('resolveApiUrl leaves already-qualified https URLs untouched', () => {
  assert.equal(
    resolveApiUrl('https://trustmart-v3-api.onrender.com/api/health', 'https://ignored.example.com'),
    'https://trustmart-v3-api.onrender.com/api/health'
  );
});
