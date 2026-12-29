const urls = [
  "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=Benoni,Gauteng",
  "https://photon.komoot.io/api/?q=Benoni,Gauteng&limit=1",
  "https://geocoding-api.open-meteo.com/v1/search?name=Benoni&count=1",
  "https://router.project-osrm.org/route/v1/driving/28.19,-26.19;28.05,-26.11?overview=false",
  "https://routing.openstreetmap.de/routed-car/route/v1/driving/28.19,-26.19;28.05,-26.11?overview=false"
];
Deno.serve(async () => {
  const out: Record<string, string> = {};
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { "User-Agent": "DeliverySPEED/1.0 (contact@deliveryspeed.example)" } });
      out[u.split("/")[2]] = `${r.status} ${(await r.text()).slice(0, 120)}`;
    } catch (e) { out[u.split("/")[2]] = "ERR " + String(e); }
  }
  return new Response(JSON.stringify(out, null, 2), { headers: { "Content-Type": "application/json" } });
});