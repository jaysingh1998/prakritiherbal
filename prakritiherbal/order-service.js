import { initializeApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-analytics.js";
import { getFirestore, collection, addDoc, serverTimestamp, doc, updateDoc } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

console.log('✅ order-service.js: Imports successful, module loading...');

const NEO_DOVE_ENDPOINT = 'https://f3135b6d-5c83-44d6-aa24-7a984859f572.neodove.com/integration/custom/9ffc78c5-f8d4-4e5a-8a15-20df6630283f/leads';
const FIRESTORE_LEADS_COLLECTION = 'Lead_Capture_Prakriti_Herbal';
const ORDER_NOTIFICATION_EMAIL = 'prakritiherbal1@gmail.com';
const WEBHOOK_URL = 'https://hooks.zapier.com/hooks/catch/YOUR_ZAPIER_HOOK_ID/';
const PINCODE_API = 'https://api.postalpincode.in/pincode/';
const SHIPROCKET_FUNCTION_URL = '/.netlify/functions/shiprocket-order';

const firebaseConfig = {
  apiKey: "AIzaSyCjeKN6beIGtqAHoxKhUkOghsGjJLgu8tQ",
  authDomain: "prakriti-herbal.firebaseapp.com",
  projectId: "prakriti-herbal",
  storageBucket: "prakriti-herbal.firebasestorage.app",
  messagingSenderId: "506254287519",
  appId: "1:506254287519:web:4cf6738ac8bb17290078aa",
  measurementId: "G-N8P0W7ZH46"
};

const app = initializeApp(firebaseConfig);
let db = null;

try {
  getAnalytics(app);
} catch (error) {
  console.warn('Firebase Analytics initialization failed (non-critical):', error);
}

try {
  db = getFirestore(app);
  console.log('Firebase Firestore initialized successfully');
} catch (error) {
  console.error('Firebase Firestore initialization failed:', error);
  // Create a mock db object so module continues to load
  db = { 
    initialized: false, 
    error: error.message,
    _isMock: true
  };
}

function generateOrderId() {
  const timestamp = Date.now().toString().slice(-8);
  const random = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `ORD-${timestamp}-${random}`;
}

async function saveLeadToFirestore(data) {
  try {
    // Check if Firestore is properly initialized
    if (!db || db._isMock) {
      console.warn('Firestore not initialized - saving to localStorage only', data);
      const leads = JSON.parse(localStorage.getItem('prakriti_leads') || '[]');
      leads.push(data);
      localStorage.setItem('prakriti_leads', JSON.stringify(leads));
      const orderId = generateOrderId();
      return { saved: false, orderId: orderId, docId: null, localStorage: true };
    }

    const orderId = generateOrderId();
    const docRef = await addDoc(collection(db, FIRESTORE_LEADS_COLLECTION), {
      ...data,
      orderId: orderId,
      createdAt: serverTimestamp()
    });
    console.log('Firestore lead saved:', docRef.id, 'Order ID:', orderId, data);
    window.lastOrderId = orderId;
    return { saved: true, orderId: orderId, docId: docRef.id };
  } catch (error) {
    console.error('Firestore save failed', error, data);
    return { saved: false, orderId: null };
  }
}

function buildOrderEmailPayload(data, orderId) {
  const name = data.f_name || data.name || 'Customer';
  const plan = data.f_plan || data.detail || '';
  const goal = data.f_goal || '';
  const address = data.f_address || '';
  const pincode = data.f_pincode || '';
  const state = data.f_state_search || data.f_state || '';
  const city = data.f_city_search || data.f_city || '';
  const phone = data.f_phone || data.mobile || '';
  const notes = data.f_comments || data.detail2 || '';

  return {
    service_id: 'service_id_required',
    template_id: 'template_id_required',
    user_id: 'user_id_required',
    template_params: {
      order_id: orderId,
      customer_name: name,
      phone: phone,
      pincode: pincode,
      state: state,
      city: city,
      address: address,
      plan: plan,
      goal: goal,
      notes: notes,
      to_email: ORDER_NOTIFICATION_EMAIL
    }
  };
}

async function notifyOrderByEmail(data, orderId) {
  if (!ORDER_NOTIFICATION_EMAIL) {
    return false;
  }

  try {
    const payload = buildOrderEmailPayload(data, orderId);
    
    // Attempt 1: Try EmailJS if configured
    if (window.emailjs && window.emailjs.send) {
      try {
        await window.emailjs.send(
          'service_id_required',
          'template_id_required',
          payload.template_params
        );
        console.log('Order email sent via EmailJS');
        return true;
      } catch (ejError) {
        console.warn('EmailJS failed, trying webhook:', ejError);
      }
    }

    // Attempt 2: Try Zapier webhook if configured
    if (WEBHOOK_URL && WEBHOOK_URL !== 'https://hooks.zapier.com/hooks/catch/YOUR_ZAPIER_HOOK_ID/') {
      const response = await fetch(WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload.template_params)
      });
      if (response.ok) {
        console.log('Order notification sent via Zapier webhook');
        return true;
      }
    }

    // Fallback: Log to console and store in localStorage for manual retrieval
    const orders = JSON.parse(localStorage.getItem('prakriti_orders') || '[]');
    orders.push({ orderId, data, timestamp: new Date().toISOString() });
    localStorage.setItem('prakriti_orders', JSON.stringify(orders));
    console.warn('Order stored locally. For email delivery, configure EmailJS or Zapier webhook.');
    console.log('Order data:', { orderId, ...data });
    
    return true;
  } catch (error) {
    console.error('Order notification error', error, data);
    return false;
  }
}

function normalizeNumericAmount(value) {
  if (!value) return 1;
  const cleaned = String(value).replace(/[₹,\s]/g, '').replace(/[^0-9.]/g, '');
  const numeric = parseFloat(cleaned);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
}

async function sendShiprocketOrderToNetlify(orderData, docId) {
  try {
    const payload = {
      docId,
      order: {
        order_id: orderData.orderId || orderData.order_id || `WEB-${docId}`,
        billing_customer_name: orderData.f_name || orderData.name || '',
        billing_phone: orderData.f_phone || orderData.mobile || '',
        billing_state: orderData.f_state_search || orderData.f_state || orderData.state || '',
        billing_city: orderData.f_city_search || orderData.f_city || orderData.city || '',
        billing_pincode: orderData.f_pincode || orderData.pincode || '',
        billing_address: orderData.f_address || orderData.address || '',
        payment_method: 'COD',
        length: 15,
        breadth: 15,
        height: 10,
        weight: 0.5,
        order_items: [
          {
            name: orderData.f_plan || orderData.plan || orderData.detail || 'Prakriti Herbal Order',
            units: 1,
            selling_price: normalizeNumericAmount(orderData.order_amount || orderData.amount || orderData.f_plan || orderData.plan)
          }
        ]
      }
    };
    
    console.log('Shiprocket payload before fetch:', payload);
    
    const response = await fetch(SHIPROCKET_FUNCTION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    
    console.log('Shiprocket response.status:', response.status);
    
    const result = await response.json();
    
    console.log('Shiprocket response body:', result);

    if (!response.ok || !result.success) {
      throw new Error(result.error || 'Shiprocket function failed');
    }
    
    // Only update Firestore if db is properly initialized
    if (result.shiprocketResponse && db && !db._isMock) {
      try {
        await updateDoc(doc(db, FIRESTORE_LEADS_COLLECTION, docId), {
          shiprocket_order_id: result.shiprocketResponse.order_id || result.shiprocketResponse.data?.order_id || null,
          shipment_id: result.shiprocketResponse.shipment_id || result.shiprocketResponse.data?.shipment_id || null,
          sync_status: result.shiprocketResponse.status || result.shiprocketResponse.data?.status || 'created',
          shiprocket_response: result.shiprocketResponse,
          shiprocket_synced_at: serverTimestamp()
        });
      } catch (updateError) {
        console.warn('Failed to update Firestore with Shiprocket response:', updateError);
      }
    }
    return result;
  } catch (error) {
    console.error('Shiprocket order create exception:', error);
    return { success: false, error: error.message };
  }
}

// Comprehensive state and city mapping for India
const INDIA_STATES_CITIES = {
  'Delhi': ['Central Delhi', 'New Delhi', 'North Delhi', 'Northeast Delhi', 'East Delhi', 'Southeast Delhi', 'South Delhi', 'Southwest Delhi', 'West Delhi', 'Northwest Delhi'],
  'Maharashtra': ['Mumbai', 'Pune', 'Nagpur', 'Thane', 'Nashik', 'Aurangabad', 'Solapur', 'Kolhapur', 'Amravati', 'Jalgaon', 'Satara', 'Sangli', 'Ratnagiri', 'Nanded'],
  'Karnataka': ['Bangalore', 'Mysore', 'Hubli', 'Gulbarga', 'Belgaum', 'Mangalore', 'Hassan', 'Bellary', 'Chikmagalur', 'Udupi', 'Bijapur', 'Raichur', 'Tumkur', 'Davangere'],
  'Tamil Nadu': ['Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli', 'Salem', 'Tirunelveli', 'Erode', 'Dindigul', 'Thoothukudi', 'Cuddalore', 'Kanchipuram', 'Villupuram', 'Vellore', 'Nagercoil'],
  'Uttar Pradesh': ['Lucknow', 'Kanpur', 'Agra', 'Varanasi', 'Meerut', 'Ghaziabad', 'Noida', 'Aligarh', 'Mathura', 'Jhansi', 'Bareilly', 'Allahabad', 'Gorakhpur', 'Firozabad'],
  'West Bengal': ['Kolkata', 'Asansol', 'Siliguri', 'Durgapur', 'Kalyani', 'Darjeeling', 'Jalpaiguri', 'Malda', 'Kharagpur', 'Burdwan', 'Purulia'],
  'Rajasthan': ['Jaipur', 'Jodhpur', 'Udaipur', 'Kota', 'Bikaner', 'Ajmer', 'Alwar', 'Pali', 'Barmer', 'Chittorgarh', 'Dungarpur', 'Tonk', 'Sikar'],
  'Gujarat': ['Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Jamnagar', 'Bhavnagar', 'Gandhinagar', 'Anand', 'Godhra', 'Junagadh', 'Surendranagar', 'Himatnagar'],
  'Punjab': ['Chandigarh', 'Amritsar', 'Ludhiana', 'Jalandhar', 'Patiala', 'Bathinda', 'Sangrur', 'Mansa', 'Ferozepur', 'Hoshiarpur', 'Barnala', 'Rupnagar'],
  'Haryana': ['Faridabad', 'Gurgaon', 'Hisar', 'Rohtak', 'Panipat', 'Ambala', 'Karnal', 'Yamunanagar', 'Sonipat', 'Fatehabad', 'Jhajjar', 'Palwal'],
  'Telangana': ['Hyderabad', 'Secunderabad', 'Warangal', 'Nizamabad', 'Vikarabad', 'Suryapet', 'Nalgonda', 'Medak', 'Adilabad', 'Karimnagar', 'Ramagundam', 'Khammam'],
  'Andhra Pradesh': ['Visakhapatnam', 'Vijayawada', 'Tirupati', 'Vijayanagaram', 'Nellore', 'Anantapur', 'Kadapa', 'Chittoor', 'Kakinada', 'Rajahmundry', 'Guntur'],
  'Madhya Pradesh': ['Indore', 'Bhopal', 'Jabalpur', 'Gwalior', 'Ujjain', 'Dewas', 'Ratlam', 'Chhindwara', 'Raisen', 'Khandwa', 'Mandsaur', 'Khargone'],
  'Bihar': ['Patna', 'Gaya', 'Bhagalpur', 'Muzaffarpur', 'Darbhanga', 'Madhubani', 'Munger', 'Saharsa', 'Purnia', 'Araria', 'Katihar', 'Supaul'],
  'Jharkhand': ['Ranchi', 'Jamshedpur', 'Dhanbad', 'Giridih', 'Hazaribagh', 'Bokaro', 'Deoghar', 'Dumka', 'Godda', 'Sahebganj', 'Jamtara'],
  'Odisha': ['Bhubaneswar', 'Cuttack', 'Rourkela', 'Balasore', 'Sambalpur', 'Berhampur', 'Balangir', 'Dhenkanal', 'Jharsuguda', 'Sundargarh', 'Bargarh'],
  'Kerala': ['Kochi', 'Thiruvananthapuram', 'Kozhikode', 'Kottayam', 'Alappuzha', 'Thrissur', 'Malappuram', 'Pathanamthitta', 'Idukki', 'Wayanad', 'Kannur'],
  'Himachal Pradesh': ['Shimla', 'Solan', 'Mandi', 'Kangra', 'Kullu', 'Hamirpur', 'Bilaspur', 'Kinnaur', 'Chamba'],
  'Uttarakhand': ['Dehradun', 'Nainital', 'Haridwar', 'Rishikesh', 'Almora', 'Pithoragarh', 'Udham Singh Nagar', 'Chamoli', 'Uttarkashi', 'Bageshwar'],
  'Goa': ['Panaji', 'Margao', 'Vasco', 'Pernem', 'Bicholim', 'Sattari', 'Tiswadi', 'Ponda', 'Sanguem', 'Quepem'],
  'Assam': ['Guwahati', 'Dispur', 'Silchar', 'Barpeta', 'Nagaon', 'Sonitpur', 'Bongaigaon', 'Tinsukia', 'Jorhat', 'Sibsagar'],
  'Meghalaya': ['Shillong', 'Tura', 'Jowai', 'Nongpoh', 'Cherrapunji', 'Mawkyrwat', 'Williamnagar'],
  'Tripura': ['Agartala', 'Udaipur', 'Ambassa', 'Kailashahar', 'Dharmanagar', 'Suryamaninagar'],
  'Mizoram': ['Aizawl', 'Lunglei', 'Saiha', 'Champhai', 'Kolasib', 'Lawngtlai'],
  'Manipur': ['Imphal', 'Bishnupur', 'Thoubal', 'Kakching', 'Churachandpur', 'Ukhrul'],
  'Nagaland': ['Kohima', 'Dimapur', 'Mokokchung', 'Tuensang', 'Wokha', 'Mon'],
  'Arunachal Pradesh': ['Itanagar', 'Naharlagun', 'Pasighat', 'Tezu', 'Ziro', 'Changlang'],
  'Jammu and Kashmir': ['Srinagar', 'Jammu', 'Leh', 'Anantnag', 'Samba', 'Kathua', 'Udhampur'],
  'Ladakh': ['Leh', 'Kargil'],
  'Chandigarh': ['Chandigarh'],
  'Puducherry': ['Puducherry', 'Yanam', 'Mahe', 'Karaikal'],
  'Andaman and Nicobar': ['Port Blair', 'Car Nicobar', 'Great Nicobar'],
  'Dadra and Nagar Haveli': ['Silvassa', 'Dadra', 'Nagar Haveli'],
  'Daman and Diu': ['Daman', 'Diu']
};

// Get all states
function getAllStates() {
  return Object.keys(INDIA_STATES_CITIES).sort();
}

// Get cities for a state
function getCitiesForState(state) {
  return INDIA_STATES_CITIES[state] || [];
}

// Use public India Post pincode API for any pincode
async function lookupPincodeLocation(pincode) {
  if (!pincode || pincode.length !== 6 || !/^\d{6}$/.test(pincode)) return null;

  try {
    const response = await fetch(`${PINCODE_API}${pincode}`);
    const result = await response.json();
    if (Array.isArray(result) && result[0]?.Status === 'Success' && result[0]?.PostOffice?.length > 0) {
      const po = result[0].PostOffice[0];
      return {
        state: po.State || '',
        city: po.District || po.Name || ''
      };
    }
    return null;
  } catch (error) {
    console.error('Pincode lookup failed:', error);
    return null;
  }
}

// Export all functions to window
window.saveLeadToFirestore = saveLeadToFirestore;
window.notifyOrderByEmail = notifyOrderByEmail;
window.lookupPincodeLocation = lookupPincodeLocation;
window.getAllStates = getAllStates;
window.getCitiesForState = getCitiesForState;
window.ORDER_NOTIFICATION_EMAIL = ORDER_NOTIFICATION_EMAIL;
window.sendShiprocketOrderToNetlify = sendShiprocketOrderToNetlify;

console.log('✅ order-service.js: ALL FUNCTIONS EXPORTED TO WINDOW');
console.log('🔍 Checking window functions:', {
  sendShiprocketOrderToNetlify: typeof window.sendShiprocketOrderToNetlify,
  saveLeadToFirestore: typeof window.saveLeadToFirestore,
  getAllStates: typeof window.getAllStates
});
