// Resupply stops, from the "AZT Northbound Resupply Stops" spreadsheet (Erin Exploring's Arizona Trail Resupply Guide).
// Edit by hand to add, remove or correct stops.
//
//   guideMile  the spreadsheet's NOBO mile marker (FarOut-style miles; its trail is 794.6 mi long)
//   mile       where that spot falls on THIS site's trail (official passage mileage, 798.7 mi long).
//              The two differ by up to ~6 miles, so each stop was placed at its trailhead / passage
//              boundary or the nearest trail point, not by copying the guide's number.
//   type       'buy' | 'mail' | 'either' (mail or buy) | 'none' (not a reliable resupply)
//   off        how far off the trail, and how to get there
//   open       optional ['MM-DD', 'MM-DD'] season; outside it the stop is shown as closed
//   lat, lng   where the marker sits: the actual store, lodge or marina the stop refers to, looked up
//              in OpenStreetMap (Dec 2026). Markers can still be dragged on the map in Cameron's
//              zone; those moves are saved with the map, not in this file.
//   at         what the marker is sitting on, shown in the stop's popup
//   approx     true where the exact building could not be found and the marker is on the street
//              or town centre instead
//   routes     optional, per alternate route (key = the alternate's passage number):
//              false = not reachable on that route; { mile, off } = different values on that route
//              (mile is then in that route's own numbering)
window.AZT_RESUPPLY = {
  "source": {
    "name": "Erin Exploring: Arizona Trail Resupply Guide",
    "url": "https://www.erinexploring.com/blog/arizona-trail-resupply-guide"
  },
  "stops": [
    {
      "id": "patagonia", "lat": 31.53933, "lng": -110.75433, "at": "Red Mountain Foods, 347 McKeown Ave (Patagonia Market is two blocks away)", "name": "Patagonia", "guideMile": 52.0, "mile": 52.5,
      "type": "buy", "off": "5 mi off trail (walk or hitch)"
    },
    {
      "id": "vail-tucson", "lat": 32.05035, "lng": -110.70871, "at": "Safeway, 13380 E Mary Ann Cleveland Way, Vail", "name": "Vail or Tucson", "guideMile": 113.0, "mile": 113.0,
      "type": "buy", "off": "6 mi to Vail or 29 mi to Tucson (hitch)"
    },
    {
      "id": "colossal-cave", "lat": 32.0625, "lng": -110.6335, "at": "Colossal Cave Mountain Park, the cave building at the end of the park road", "approx": true, "name": "Colossal Cave Mountain Park", "guideMile": 119.0, "mile": 119.6,
      "type": "mail", "off": "1.2 mi off trail (walk)",
      "notes": "No fee for package holding. Write “Hold for AZT hiker” and your ETA on the box, and mail to:\n\n[Hiker’s Legal Name] c/o Colossal Cave Mountain Park\n16721 E. Old Spanish Trail\nVail, AZ 85641"
    },
    {
      "id": "summerhaven", "lat": 32.44291, "lng": -110.75933, "at": "Mt Lemmon General Store, Summerhaven", "name": "Mount Lemmon / Summerhaven", "guideMile": 184.0, "mile": 184.5,
      "type": "either", "off": "on trail",
      "notes": "Mail to either the general store or the post office.\n\nMt. Lemmon General Store (include your ETA and phone number):\n[Hiker’s Name]\nc/o Mt Lemmon General Store\n12856 N. Sabino Canyon Parkway\nMount Lemmon, AZ 85619\n\nPost office:\n[Hiker’s Name]\nGeneral Delivery\nMount Lemmon, AZ 85619"
    },
    {
      "id": "oracle-cody", "lat": 32.61032, "lng": -110.76396, "at": "Oracle town centre, at the post office on E American Ave", "name": "Oracle (via Cody Trail #9)", "guideMile": 195.0, "mile": 201.3,
      "type": "buy", "off": "2 mi off trail (walk via Cody Trail #9)"
    },
    {
      "id": "oracle-hwy77", "lat": 32.61175, "lng": -110.77099, "at": "Oracle Patio Cafe & Market, E American Ave, Oracle town centre", "name": "Oracle (from Highway 77 crossing)", "guideMile": 205.0, "mile": 209.0,
      "type": "buy", "off": "2 mi off trail (hitch)"
    },
    {
      "id": "kearny", "lat": 33.05918, "lng": -110.90577, "at": "Alden Road, Kearny: the grocery store and post office", "approx": true, "name": "Kearny", "guideMile": 262.5, "mile": 265.7,
      "type": "buy", "off": "7 mi off trail (hitch)"
    },
    {
      "id": "superior", "lat": 33.29362, "lng": -111.10003, "at": "Save Money Market, 420 W Main St, Superior", "name": "Superior", "guideMile": 300.0, "mile": 303.0,
      "type": "buy", "off": "6.5 mi off trail (hitch)"
    },
    {
      "id": "roosevelt-lake", "lat": 33.67221, "lng": -111.138, "at": "Roosevelt Lake Marina", "name": "Roosevelt Lake", "guideMile": 343.7, "mile": 346.9,
      "type": "mail", "off": "0.2 mi off trail (walk)",
      "notes": "Mail to Roosevelt Lake Marina, which has a $10 pickup fee. Write “Hold for AZT Hiker” and your ETA on the box.\n\n[Hiker’s Name] c/o Roosevelt Lake Marina\n28085 N. Hwy. 188\nRoosevelt, AZ 85545"
    },
    {
      "id": "payson", "lat": 34.23971, "lng": -111.31768, "at": "Safeway, 401 S Clark Rd, Payson", "name": "Payson", "guideMile": 385.0, "mile": 387.6,
      "type": "buy", "off": "32 mi off trail (hitch)"
    },
    {
      "id": "pine", "lat": 34.37707, "lng": -111.44978, "at": "THAT Brewery & Pub, 3270 N Hwy 87, Pine (Ponderosa Market is 0.6 mi north)", "name": "Pine", "guideMile": 457.0, "mile": 459.7,
      "type": "either", "off": "1 mi off trail (walk)",
      "notes": "THAT Brewery & Pub (write your ETA and phone number on the package; closed Wednesdays and Thursdays):\nTHAT Brewery & Pub\nAZ Trail Hiker - [Hiker Name]\nPO Box 90\nPine, AZ 85544\n\nPost office general delivery:\n[Hiker Name]\nGeneral Delivery\nPine, AZ 85544"
    },
    {
      "id": "mormon-lake", "lat": 34.9114, "lng": -111.46704, "at": "Mormon Lake Lodge and Country Store, 1971 Mormon Lake Rd", "name": "Mormon Lake", "guideMile": 532.7, "mile": 536.4,
      "type": "either", "off": "1.3 mi off trail (walk)",
      "notes": "Mail via UPS or FedEx, with your ETA written on the box:\n\n[Hiker Name] c/o Mormon Lake Lodge\n1971 Mormon Lake Rd\nMormon Lake, AZ 86038"
    },
    {
      "id": "flagstaff-urban", "lat": 35.19855, "lng": -111.64807, "at": "Heritage Square, downtown Flagstaff", "name": "Flagstaff (via Flagstaff Urban Trail)", "guideMile": 565.0, "mile": 568.7,
      "type": "buy", "off": "4.5 mi off trail (walk)",
      "routes": { "33": { "mile": 574.0, "off": "about 1 mi off the urban route (walk)" } },
      "notes": "Choose which way into Flagstaff you want to go. The guide’s author took the Flagstaff Urban Trail (Passage 33, the dashed alternate on this map) so she wouldn’t have to hitch."
    },
    {
      "id": "flagstaff-main", "lat": 35.22575, "lng": -111.5786, "at": "Safeway, 4910 N US-89, east Flagstaff: the nearest full grocery to this exit. The guide’s 8 miles is the hitch to downtown", "name": "Flagstaff (from the main AZT route)", "guideMile": 586.0, "mile": 589.4,
      "type": "buy", "off": "8 mi off trail (hitch)",
      "routes": { "33": false },
      "notes": "Choose which way into Flagstaff you want to go. The guide’s author took the Flagstaff Urban Trail (Passage 33, the dashed alternate on this map) so she wouldn’t have to hitch."
    },
    {
      "id": "tusayan", "lat": 35.9736, "lng": -112.12656, "at": "Tusayan town centre on Highway 64", "approx": true, "name": "Tusayan", "guideMile": 690.0, "mile": 691.7,
      "type": "buy", "off": "0.7 mi off trail (walk)"
    },
    {
      "id": "south-rim", "lat": 36.05336, "lng": -112.1212, "at": "Canyon Village Market, Market Plaza (next to Mather Campground)", "name": "Grand Canyon South Rim (Mather Campground / Grand Canyon Village)", "short": "Grand Canyon South Rim",
      "guideMile": 695.0, "mile": 698.0,
      "type": "buy", "off": "on trail",
      "notes": "Northbound in spring, resupply here for the rest of the trail: the North Rim’s services are most likely still closed."
    },
    {
      "id": "north-rim", "lat": 36.21025, "lng": -112.06087, "at": "North Rim General Store, at the campground", "name": "Grand Canyon North Rim General Store & Campground", "short": "North Rim store",
      "guideMile": 717.5, "mile": 721.5,
      "type": "none", "off": "0.5 mi off trail (walk)",
      "open": ["05-15", "10-15"], "season": "May 15 – Oct 15",
      "notes": "Store and services are open May 15 – October 15. Don’t rely on it as a resupply stop."
    }
  ]
};
