// Local invoker for shiprocket-order Netlify function
// WARNING: This will call the real Shiprocket API using provided credentials.
process.env.SHIPROCKET_EMAIL = "prakritiherbal1@gmail.com";
process.env.SHIPROCKET_PASSWORD = "&8K^My^DrRlXl8XDkLDrXcOgW8%Q*@8t";

const fn = require('./shiprocket-order.js');

(async () => {
  const event = {
    httpMethod: 'POST',
    body: JSON.stringify({
      order: {
        order_id: 'TEST-ORDER-LOCAL-1',
        order_date: new Date().toISOString(),
        billing_customer_name: 'Test User',
        billing_phone: '9123456789',
        billing_state: 'Haryana',
        billing_city: 'Gurgaon',
        billing_pincode: '122001',
        billing_address: 'Test address',
        payment_method: 'COD',
        order_items: [ { name: 'Slim Fit Pro - Test', sku: 'TEST-SKU', units: 1, selling_price: 1 } ]
      }
    })
  };

  try {
    const res = await fn.handler(event, {});
    console.log('Function returned (statusCode):', res.statusCode);
    try { console.log(JSON.stringify(JSON.parse(res.body), null, 2)); } catch(e){ console.log(res.body); }
  } catch (err) {
    console.error('Invocation error:', err);
  }
})();
