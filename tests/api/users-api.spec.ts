import { test, expect } from '@playwright/test';
test.describe('Users API', () => {
  test('GET /users returns a paginated list', async ({ request }) => {
    const res = await request.get('/users?limit=6&skip=6');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.users)).toBeTruthy();
    expect(body.users.length).toBeGreaterThan(0);
    expect(body).toHaveProperty('total');
    expect(body.users[0]).toHaveProperty('email');
  });
  test('GET /users/:id returns 404 for a non-existent user', async ({ request }) => {
    const res = await request.get('/users/999999');
    expect(res.status()).toBe(404);
  });
  test('POST /users/add creates a user and echoes submitted fields', async ({ request }) => {
    const res = await request.post('/users/add', {
      data: { firstName: 'Priya', lastName: 'Sharma', age: 29 },
    });
    expect([200, 201]).toContain(res.status());
    const body = await res.json();
    expect(body.firstName).toBe('Priya');
    expect(body.lastName).toBe('Sharma');
    expect(body).toHaveProperty('id');
  });
  test('PUT /users/:id updates a user', async ({ request }) => {
    const res = await request.put('/users/2', {
      data: { lastName: 'Owais-Updated' },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.lastName).toBe('Owais-Updated');
  });
  test('DELETE /users/:id removes a user', async ({ request }) => {
    const res = await request.delete('/users/1');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.isDeleted).toBe(true);
  });
});
