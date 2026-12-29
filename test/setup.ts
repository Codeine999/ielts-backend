// Requests made with app.handle have no address, so every test would share one guest limit.
// The limit itself is tested in guest-quota.test.ts.
process.env.GUEST_TEST_LIMIT = '1000000';
// A key in .env must not make the tests call, and pay for, a real model.
process.env.LLM_API_KEY = '';
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';
