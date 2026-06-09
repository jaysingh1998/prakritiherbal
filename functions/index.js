const functions = require('firebase-functions');
const admin = require('firebase-admin');

admin.initializeApp();

const SHIPROCKET_EMAIL = functions.config().shiprocket?.email;
const SHIPROCKET_PASSWORD = functions.config().shiprocket?.password;
const SHIPROCKET_AUTH_URL = 'https://apiv2.shiprocket.in/v1/external/auth/login';
const SHIPROCKET_ORDER_URL = 'https://apiv2.shiprocket.in/v1/external/orders/create/adhoc';

function buildShiprocketOrderPayload(data, docId) {
  const planName = data.f_plan || data.plan || data.detail || 'Prakriti Herbal Order';
  const orderId = data.orderId || data.order_id || `WEB-${docId}`;
  const itemName = typeof planName === 'string' && planName.trim() ? planName.trim() : 'Prakriti Herbal Plan';
  const price = Number(data.order_amount || data.amount || 1) || 1;

  return {
    order_id: orderId,
    order_date: new Date().toISOString(),
    billing_customer_name: data.f_name || data.name || '',
    billing_phone: data.f_phone || data.mobile || '',
    billing_state: data.f_state_search || data.f_state || data.state || '',
    billing_city: data.f_city_search || data.f_city || data.city || '',
    billing_pincode: data.f_pincode || data.pincode || '',
    billing_address: data.f_address || data.address || '',
    payment_method: 'COD',
    order_items: [
      {
        name: itemName,
        sku: itemName.substring(0, 50),
        units: 1,
        selling_price: price
      }
    ]
  };
}

async function shiprocketAuthenticate() {
  const response = await fetch(SHIPROCKET_AUTH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: SHIPROCKET_EMAIL,
      password: SHIPROCKET_PASSWORD
    })
  });

  const authResult = await response.json();
  if (!response.ok || !authResult?.token) {
    throw new Error(`Shiprocket auth failed: ${response.status} ${JSON.stringify(authResult)}`);
  }

  return authResult.token;
}

exports.createShiprocketOrderOnFirestoreCreate = functions.region('asia-south1')
  .firestore.document('Lead_Capture_Prakriti_Herbal/{docId}')
  .onCreate(async (snap, context) => {
    const logger = functions.logger;
    const data = snap.data();
    const docRef = snap.ref;

    if (!SHIPROCKET_EMAIL || !SHIPROCKET_PASSWORD) {
      logger.error('Missing Shiprocket credentials in Functions config.');
      await docRef.update({
        shiprocket_sync_status: 'missing_credentials',
        shiprocket_sync_error: 'Shiprocket credentials not configured'
      });
      return null;
    }

    if (data.shiprocket_order_id || data.sync_status === 'success' || data.shiprocket_sync_status === 'success') {
      logger.info('Order already synced to Shiprocket, skipping.', { docId: snap.id });
      return null;
    }

    try {
      const token = await shiprocketAuthenticate();
      const payload = buildShiprocketOrderPayload(data, snap.id);
      const response = await fetch(SHIPROCKET_ORDER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(`Shiprocket create order failed: ${response.status} ${JSON.stringify(result)}`);
      }

      const shiprocketOrderId = result.order_id || result.data?.order_id || result.data?.order?.order_id || null;
      const shipmentId = result.shipment_id || result.data?.shipment_id || result.data?.order?.shipment_id || null;
      const syncStatus = result.status || result.data?.status || 'created';

      await docRef.update({
        shiprocket_order_id: shiprocketOrderId,
        shipment_id: shipmentId,
        sync_status: syncStatus,
        shiprocket_response: result,
        shiprocket_synced_at: admin.firestore.FieldValue.serverTimestamp()
      });

      logger.info('Shiprocket order created successfully.', {
        docId: snap.id,
        shiprocketOrderId,
        shipmentId,
        syncStatus
      });
      return null;
    } catch (error) {
      logger.error('Shiprocket sync error.', { docId: snap.id, error: error.message });
      await docRef.update({
        shiprocket_sync_status: 'failed',
        shiprocket_sync_error: error.message,
        shiprocket_response_error: error.stack || null,
        shiprocket_last_attempt: admin.firestore.FieldValue.serverTimestamp()
      });
      return null;
    }
  });
