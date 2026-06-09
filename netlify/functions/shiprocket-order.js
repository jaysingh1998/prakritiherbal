const SHIPROCKET_AUTH_URL = 'https://apiv2.shiprocket.in/v1/external/auth/login';
const SHIPROCKET_ORDER_URL = 'https://apiv2.shiprocket.in/v1/external/orders/create/adhoc';

exports.handler = async function(event, context) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ success: false, error: 'Method not allowed' }) };
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch (error) {
    return { statusCode: 400, body: JSON.stringify({ success: false, error: 'Invalid JSON body' }) };
  }

  const shiprocketEmail = process.env.SHIPROCKET_EMAIL;
  const shiprocketPassword = process.env.SHIPROCKET_PASSWORD;
  if (!shiprocketEmail || !shiprocketPassword) {
    return {
      statusCode: 500,
      body: JSON.stringify({ success: false, error: 'Shiprocket credentials not configured' })
    };
  }

  const order = payload.order || {};
  const authBody = {
    email: shiprocketEmail,
    password: shiprocketPassword
  };

  try {
    const authResp = await fetch(SHIPROCKET_AUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(authBody)
    });
    const authJson = await authResp.json();
    if (!authResp.ok || !authJson.token) {
      return {
        statusCode: 502,
        body: JSON.stringify({ success: false, error: 'Shiprocket auth failed', details: authJson })
      };
    }

    const shiprocketResp = await fetch(SHIPROCKET_ORDER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authJson.token}`
      },
      body: JSON.stringify(order)
    });
    const shiprocketJson = await shiprocketResp.json();
    if (!shiprocketResp.ok) {
      return {
        statusCode: 502,
        body: JSON.stringify({ success: false, error: 'Shiprocket create order failed', details: shiprocketJson })
      };
    }

    return {
      statusCode: 200,
      body: JSON.stringify({ success: true, shiprocketResponse: shiprocketJson })
    };
  } catch (error) {
    return {
      statusCode: 500,
      body: JSON.stringify({ success: false, error: error.message })
    };
  }
};
