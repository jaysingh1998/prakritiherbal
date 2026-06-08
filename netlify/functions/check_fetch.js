// Check fetch connectivity to Shiprocket auth endpoint
(async ()=>{
  try {
    const resp = await fetch('https://apiv2.shiprocket.in/v1/external/auth/login', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({email:'test', password:'test'})
    });
    console.log('status', resp.status);
    const txt = await resp.text();
    console.log('body:', txt);
  } catch (err) {
    console.error('fetch error:', err.stack || err.message);
  }
})();
