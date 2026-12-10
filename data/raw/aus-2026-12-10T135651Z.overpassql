[out:json][timeout:120][bbox:25.3027,55.4832,25.3193,55.5007];
way["highway"~"^(footway|path|pedestrian|steps|cycleway|living_street|corridor|service|residential|unclassified|tertiary|tertiary_link|track|primary|primary_link|secondary|secondary_link|trunk|trunk_link)$"]->.walk;
(.walk; .walk >;);
out body;
(
  nwr["entrance"];
  nwr["highway"="bus_stop"];
  nwr["public_transport"="platform"];
  nwr["amenity"~"^(library|clinic|doctors|hospital|parking|university|college|bus_station)$"];
  nwr["barrier"~"^(gate|lift_gate)$"];
  nwr["building"]["name"];
);
out tags center;
