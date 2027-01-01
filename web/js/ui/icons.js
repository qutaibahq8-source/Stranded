// =====================================================================
//  STRANDED — icon set. 24x24 line icons, stroke = currentColor.
//  ICONS[key] holds inner SVG markup; icon(key) wraps it in an <svg>.
// =====================================================================

const F = 'fill="currentColor"';
const FS = 'fill="currentColor" fill-opacity=".22"';

export const ICONS = {
  // ---------------------------------------------------------------- resources
  wood: `<path d="M19 6H9.6a2.5 3 0 0 0 0 6"/><ellipse cx="19" cy="9" rx="2.5" ry="3"/><ellipse cx="19" cy="9" rx=".9" ry="1.1"/>
         <path d="M16.5 12H5.6a2.5 3 0 0 0 0 6h10.9"/><ellipse cx="16.5" cy="15" rx="2.5" ry="3" ${FS}/><ellipse cx="16.5" cy="15" rx=".9" ry="1.1"/>`,
  stone: `<path d="M3.5 17.5l2.8-6.8L11 6.8l5.2 1.4 3.8 5.3-1.6 4.8H5.2z" ${FS}/><path d="M11 6.8l1.2 5.2 6.2 1.4M12.2 12l-5.4 5.8"/>`,
  fiber: `<path d="M12 21v-9.5"/><path d="M12 11.5C11 7.5 8.4 5 4.5 4"/><path d="M12 11.5c1-4 3.6-6.5 7.5-7.5"/><path d="M12 13c-2-2.6-4.6-3.8-8-3.6"/><path d="M12 13c2-2.6 4.6-3.8 8-3.6"/><path d="M9.6 15.5h4.8M9.9 17.5h4.2"/>`,
  scrap: `<path d="M3.5 8.5l6-3 4 2.8 6.5-2-1.8 7 3 4-7.2 2-3.8-3-5.5 2 1.2-6z" ${FS}/><path d="M8.5 10.5l3 2M13.5 13.5l3-1"/><circle cx="7" cy="8.8" r=".7" ${F}/><circle cx="17.3" cy="7.6" r=".7" ${F}/><circle cx="16.5" cy="17.4" r=".7" ${F}/>`,
  hide: `<path d="M8 3.5c1.3 1.8 6.7 1.8 8 0l1.2 3.7 3 1.1-2 4 2 4-3 1.1L16 21c-2-1.2-6-1.2-8 0l-1.2-3.6-3-1.1 2-4-2-4 3-1.1z" ${FS}/><path d="M12 7.5v9" opacity=".5"/>`,

  // ---------------------------------------------------------------- food & water
  coconut: `<circle cx="12" cy="13" r="7.5" ${FS}/><circle cx="10" cy="10.2" r="1" ${F}/><circle cx="13.8" cy="9.8" r="1" ${F}/><circle cx="12" cy="13" r="1" ${F}/><path d="M6.5 16.5c2.2 1.6 5.3 2.4 9 1.5" opacity=".55"/>`,
  berries: `<circle cx="8.8" cy="14" r="3"/><circle cx="15.2" cy="14.6" r="3" ${FS}/><circle cx="11.8" cy="19" r="2.5"/><path d="M12 11V5"/><path d="M12 7.2c2-2 4.8-2.2 6.5-.4-2 1.4-4.5 1.5-6.5.4z" ${FS}/>`,
  meat_raw: `<path d="M4.8 9.5c1.2-4 7-6.2 11.2-4.2 4.2 2 5 7.3 2 10.4-3 3.1-9 5-12 2.1-2.4-2.3-2-5.3-1.2-8.3z" ${FS}/><path d="M8.5 11.5c2-1 4.2-.4 5.4 1.6" opacity=".7"/><circle cx="15.6" cy="9.2" r="1.6"/>`,
  meat_cooked: `<ellipse cx="15" cy="9" rx="5.6" ry="4.6" transform="rotate(-40 15 9)" ${FS}/><path d="M11.2 13l-4.6 4.6"/><circle cx="5.3" cy="17.2" r="1.5"/><circle cx="6.8" cy="18.7" r="1.5"/><path d="M13 7.4c1.1-.6 2.6-.5 3.6.5M12.4 10c1-.4 2.2-.2 3 .6" opacity=".6"/>`,
  fish_raw: `<path d="M2.8 12c2.6-3.6 6.2-5.4 10-5.4 2.6 0 4.6 1 6.2 2.6l2.4-2.2v10l-2.4-2.2c-1.6 1.6-3.6 2.6-6.2 2.6-3.8 0-7.4-1.8-10-5.4z" ${FS}/><circle cx="7" cy="11" r=".9" ${F}/><path d="M9.6 9.4c.8 1.6.8 3.6 0 5.2M12.4 9.6c-.6 1.6-.6 3.2 0 4.8" opacity=".6"/>`,
  fish_cooked: `<path d="M3.5 13c2.5-3.2 5.8-4.8 9.2-4.8 2.4 0 4.3.9 5.7 2.3L21 8.6v8.8l-2.6-1.9c-1.4 1.4-3.3 2.3-5.7 2.3-3.4 0-6.7-1.6-9.2-4.8z" ${FS}/><path d="M7.5 10.6l1.6 4.8M10.6 9.6l1.6 6.8M13.8 9.4l1.4 6.6" opacity=".7"/><path d="M8 5.5c0-1 1-1.4 1-2.4M12 5.5c0-1 1-1.4 1-2.4" opacity=".55"/>`,
  bait: `<path d="M5 14.5l4.5-5.5 3 1.5-4.4 5.6z" ${FS}/><path d="M11 16.8l4.2-5.6 3 1.4-4.2 5.8z" ${FS}/><path d="M13.6 3.5v4.2a2.6 2.6 0 0 1-5.2 0" /><path d="M13.6 3.5l-1 .9"/>`,
  fishing_rod: `<path d="M4 20.5L19.5 3.5"/><circle cx="7.2" cy="15.2" r="2.2" ${FS}/><path d="M19.5 3.5v11.2"/><path d="M19.5 17.5v1.8a1.5 1.5 0 0 1-3 0" /><circle cx="19.5" cy="16" r="1.2" ${F}/>`,
  fish_trap: `<path d="M4 8.5c0-1.4 2.7-2.5 6-2.5h6.5l3.5 6-3.5 6H10c-3.3 0-6-1.1-6-2.5z" ${FS}/><path d="M8 6.3v11.4M12 6v12M16.5 6v12" opacity=".6"/><path d="M20 12h-3"/><path d="M3 20.5h18" opacity=".55"/>`,
  can: `<path d="M6 6v12c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6"/><ellipse cx="12" cy="6" rx="6" ry="2.5"/><path d="M6 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5M6 14.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5" opacity=".55"/>`,
  bottle: `<path d="M10 2.5h4"/><path d="M10.5 2.5V6L8.5 9v11a1.5 1.5 0 0 0 1.5 1.5h4a1.5 1.5 0 0 0 1.5-1.5V9l-2-3V2.5"/><path d="M8.5 12.5h7v5h-7z" ${FS}/>`,
  flask: `<circle cx="12" cy="14.2" r="6.5" ${FS}/><path d="M10.5 7.8V5h3v2.8M9.8 3.5h4.4"/><path d="M5.6 12.6C4.4 9 6.5 5.4 10.5 5"/><path d="M8.5 14.2h7" opacity=".55"/>`,

  // ---------------------------------------------------------------- medical
  bandage: `<rect x="2.6" y="9" width="18.8" height="6" rx="3" transform="rotate(-45 12 12)" ${FS}/><rect x="9.5" y="9.5" width="5" height="5" rx="1" transform="rotate(-45 12 12)"/><circle cx="11" cy="12" r=".55" ${F}/><circle cx="13" cy="12" r=".55" ${F}/><circle cx="12" cy="11" r=".55" ${F}/><circle cx="12" cy="13" r=".55" ${F}/>`,
  medkit: `<rect x="3" y="7" width="18" height="13" rx="2" ${FS}/><path d="M9 7V5h6v2"/><path d="M12 10.5v6M9 13.5h6"/>`,

  // ---------------------------------------------------------------- ammo
  arrow: `<path d="M5 19L18 6"/><path d="M19.5 4.5l-6.6 1.9 4.7 4.7z" ${F}/><path d="M5 19l-1.2-3.2M5 19l3.2 1.2M7.4 16.6l-1.2-3.2M7.4 16.6l3.2 1.2"/>`,
  ammo_pistol: `<path d="M6.5 9.5a2.25 2.25 0 0 1 4.5 0V20H6.5z" ${FS}/><path d="M6.5 15.5H11"/><path d="M13 9.5a2.25 2.25 0 0 1 4.5 0V20H13z" ${FS}/><path d="M13 15.5h4.5"/>`,
  ammo_rifle: `<path d="M4.8 20.5V10l1.7-5.5L8.2 10v10.5z" ${FS}/><path d="M10.3 20.5V10L12 4.5l1.7 5.5v10.5z" ${FS}/><path d="M15.8 20.5V10l1.7-5.5 1.7 5.5v10.5z" ${FS}/><path d="M4.8 16.5h3.4M10.3 16.5h3.4M15.8 16.5h3.4"/>`,

  // ---------------------------------------------------------------- tools & weapons
  hatchet: `<path d="M6 21L14.6 6.2"/><path d="M12.8 4.6l3.6 2.1 3.2-1.5c.8 2.6-.3 5.4-2.5 6.6l-2.7-1.9-3 .2z" ${FS}/><path d="M12.3 8.6l2.4 1.4M11.6 9.9l2.4 1.4"/>`,
  spear: `<path d="M3.5 20.5L15.2 8.8"/><path d="M14.8 9.2l1.4-4.4 4.6-1.6-1.6 4.6z" ${FS}/><path d="M13.2 9.4l1.4 1.4M12.2 10.4l1.4 1.4"/>`,
  bow: `<path d="M5 3.5c8.5 0 15.5 7 15.5 15.5"/><path d="M5 3.5L20.5 19" opacity=".55"/><path d="M6.5 16.5L16 7"/><path d="M17.4 5.6l-4.3 1 3.2 3.2z" ${F}/><path d="M6.5 16.5l-.8-2.4M6.5 16.5l2.4.8"/>`,
  pistol: `<path d="M3 6.2h17v3.9H3z" ${FS}/><path d="M5 10.1h5.2L8.6 20H4z"/><path d="M10.2 10.1v3H8.4"/><path d="M20 7.4h1.6"/>`,
  rifle: `<path d="M2 10.6L7 9v3.3L2 14z" ${FS}/><path d="M7 8h8.2v3.3H7z"/><path d="M15.2 8.4h4.4v2.3h-4.4M19.6 9.5H22.5"/><path d="M10.6 11.3c.2 2.2 1 4 2.5 5.5l-2 1.1c-1.6-1.8-2.4-4.1-2.4-6.6" ${FS}/><path d="M8 11.3l-1 3.6h1.6l.9-3.6"/>`,
  torch: `<path d="M10 22l1.2-10.5h1.6L14 22z" ${FS}/><path d="M12 2.5c2.5 2.3 3.6 4.4 3.1 6.4-.4 1.5-1.6 2.3-3.1 2.3s-2.7-.8-3.1-2.3c-.4-1.6.5-3.3 1.9-4.4.2 1.2.7 1.8 1.2 2.1.3-1.3.2-2.7 0-4.1z"/>`,
  campfire: `<path d="M4 20.5l16-4M20 20.5L4 16.5"/><path d="M12 3c3 3 4.6 5.6 4.1 8.1-.4 2-2.1 3.3-4.1 3.3s-3.7-1.3-4.1-3.3c-.4-2 .8-4 2.6-5.3.3 1.5 1 2.3 1.6 2.6.4-1.7.3-3.5-.1-5.4z" ${FS}/>`,

  // ---------------------------------------------------------------- key items
  toolbox: `<rect x="3" y="9" width="18" height="11" rx="1.5" ${FS}/><path d="M9 9V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5V9"/><path d="M3 13.5h18"/><path d="M10 12v3h4v-3"/>`,
  flare: `<path d="M3 7h13a3 3 0 0 1 0 6h-5l-1.5 7H5l1.5-7H3z" ${FS}/><path d="M19 10h2.5"/><circle cx="16" cy="10" r="1.2"/>`,

  // ---------------------------------------------------------------- plane parts
  part_cowling: `<path d="M4 12a8 8 0 0 1 16 0v5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" ${FS}/><circle cx="12" cy="11" r="2.6"/><path d="M6.8 16.5h3M14.2 16.5h3"/>`,
  part_rudder: `<path d="M4.5 20.5l3-14.5h3.8l-1 14.5z"/><path d="M11.8 6h3.6l4.1 14.5h-8.3z" ${FS}/><path d="M11.6 8v10.5" stroke-dasharray="1.2 1.6"/>`,
  part_aileron: `<path d="M2 12.5c3.2-3.2 8.6-4.3 13.6-3.4l-.8 4.4c-4.9-.5-9.6-.1-12.8-1z"/><path d="M15.8 9.3l6 2.3-1.6 2.7-5.2-1z" ${FS}/><path d="M14.8 9.6v3.8" stroke-dasharray="1 1.4"/>`,
  part_fuel_pump: `<rect x="7" y="7" width="10" height="10" rx="2" ${FS}/><path d="M2 12h5M17 12h5M12 7V4M10 4h4M12 17v3"/><circle cx="12" cy="12" r="2.2"/>`,
  part_magneto: `<rect x="5" y="6" width="14" height="14" rx="2" ${FS}/><path d="M8 6V4h8v2"/><path d="M13.2 9l-3 4.2h3.6l-3 4.3"/>`,
  part_battery: `<rect x="3" y="7" width="18" height="13" rx="1.5" ${FS}/><path d="M6.5 7V5h3v2M14.5 7V5h3v2"/><path d="M6.6 13.5h3.4M15.8 11.8v3.4M14.1 13.5h3.4"/>`,
  part_propeller: `<circle cx="12" cy="12" r="2.1"/>
         <path d="M12 9.9c-1.2-3-1.2-5.6 0-7.6 1.4 2 1.4 4.6 0 7.6z" ${FS}/>
         <path d="M12 9.9c-1.2-3-1.2-5.6 0-7.6 1.4 2 1.4 4.6 0 7.6z" ${FS} transform="rotate(120 12 12)"/>
         <path d="M12 9.9c-1.2-3-1.2-5.6 0-7.6 1.4 2 1.4 4.6 0 7.6z" ${FS} transform="rotate(240 12 12)"/>`,
  fuel_can: `<path d="M6 5h9l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" ${FS}/><path d="M8 5V3h4v2"/><path d="M8.2 10.5l6.6 6.6M14.8 10.5l-6.6 6.6" opacity=".6"/>`,

  // ---------------------------------------------------------------- animals, levels, bases
  paw: `<ellipse cx="12" cy="15.8" rx="4.6" ry="3.8" ${FS}/><ellipse cx="5.6" cy="11" rx="1.7" ry="2.3"/><ellipse cx="9.6" cy="6.6" rx="1.7" ry="2.5"/><ellipse cx="14.4" cy="6.6" rx="1.7" ry="2.5"/><ellipse cx="18.4" cy="11" rx="1.7" ry="2.3"/>`,
  star: `<path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2l-5.6 3.1 1.2-6.3L3 9.6l6.3-.8z" ${FS}/>`,
  weight: `<path d="M6.5 9h11l2.5 11.5H4z" ${FS}/><circle cx="12" cy="6" r="2.8"/>`,
  boot: `<path d="M8 3.5h6V13c0 1 .8 1.6 2 2l3 1c1 .4 1.5 1.2 1.5 2.3V20H8z" ${FS}/><path d="M8 17.2h12M10.5 7H14M10.5 10H14"/>`,
  feather: `<path d="M19.5 3.5C12 3.5 7 8.6 6.4 16.6c8-.2 13.1-5 13.1-13.1z" ${FS}/><path d="M4 20.5L15.5 8M9.6 14.4l-.2-4M12.6 11.2l4.2-.2"/>`,
  bone: `<path d="M7.2 14.2l7-7a2.5 2.5 0 1 1 3.3-2.8 2.5 2.5 0 1 1 2.1 3.9l-8.3 8.3a2.5 2.5 0 1 1-3.6 2.9 2.5 2.5 0 1 1-.5-5.3z" ${FS}/>`,
  tooth: `<path d="M7 3.5c3 1 7 1 10 0 1 4-1 11.5-7.5 17C9 15.500 6.500 9 7 3.500z" ${FS}/><path d="M7.300 7c3 .9 6.500.9 9.600 0M10.500 11.500l.8 4.500"/>`,
  meat_prime: `<path d="M4 11c0-4.500 4.500-7 9-6.500 4 .5 7.500 3 7.500 7 0 4.500-4 7.500-9 7.500S4 15.500 4 11z" ${FS}/><circle cx="9" cy="10" r="2.200"/><path d="M13 9c2 .2 3.500 1.200 4.200 2.800M12 14.500c2 .6 3.600.3 5-.7"/>`,
  ore: `<path d="M3.500 17.500l2.800-6.800L11 6.800l5.200 1.400 3.800 5.300-1.600 4.800H5.200z" ${FS}/><path d="M8 14.500l2.500-3.500 2 2 2.500-2.800 1.600 2.800" /><circle cx="9.600" cy="16" r=".8" ${F}/><circle cx="14" cy="15.600" r=".8" ${F}/>`,
  ingot: `<path d="M3 16.500l2.500-5h6l2.500 5z" ${FS}/><path d="M10.500 16.500l2.500-5h6l2.500 5z"/><path d="M7 11l2.500-4.500h6L18 11" ${FS}/>`,
  sedative: `<path d="M9.500 3h5M10.500 3v5.500L6 17c-.9 1.800.3 4 2.400 4h7.200c2.100 0 3.300-2.200 2.400-4l-4.500-8.500V3"/><path d="M7.800 14.500h8.400l1.400 2.900c.5 1.200-.4 2.400-1.700 2.400H8.100c-1.300 0-2.200-1.200-1.700-2.400z" ${FS}/><path d="M18.500 4h3l-3 3.500h3"/>`,
  tranq_arrow: `<path d="M5 19L18 6"/><path d="M19.500 4.500l-6.600 1.900 4.700 4.700z" ${F}/><path d="M5 19l-1.200-3.200M5 19l3.200 1.200"/><path d="M17.500 15.500c1.300 1.600 2 2.700 2 3.700a2 2 0 0 1-4 0c0-1 .7-2.100 2-3.700z" ${FS}/>`,
  club: `<path d="M5.500 20.500L11 12.500"/><path d="M9.300 11.800C10 7 13.500 3.200 17.300 3.200c2.300 0 3.700 1.900 3.100 4.200-.9 3.400-4.700 6.100-8.900 6.300z" ${FS}/><circle cx="15" cy="7.500" r=".7" ${F}/><circle cx="17.300" cy="6.300" r=".7" ${F}/><circle cx="13.500" cy="10.200" r=".7" ${F}/>`,
  pickaxe: `<path d="M5.500 20.500L15 8"/><path d="M5 7.500c4-3.800 9.500-4.500 14-.7 1.600 3.600 1.700 7 .4 10.200-1-5-4.400-8.800-14.400-9.500z" ${FS}/>`,
  saddle: `<path d="M4 8c2.500 1.800 5 2.300 8 2.300S17.500 9 20 6c.8 3.500-.4 7.200-3.500 8.500-3 1.200-7 1-9.500-.3C5 13 4 10.500 4 8z" ${FS}/><path d="M9 14.800V18M15 14.800V18"/><path d="M7.500 18h3l-.4 2.500H7.900zM13.500 18h3l-.4 2.500h-2.200z"/>`,
  b_foundation: `<path d="M3 11l9-4 9 4-9 4z" ${FS}/><path d="M3 11v4l9 4 9-4v-4M12 15v4M6.500 9.500l9 4M9.500 8.200l9 4" opacity=".8"/>`,
  b_wall: `<path d="M4 4.500h16v15H4z" ${FS}/><path d="M8 4.500v15M12 4.500v15M16 4.500v15"/>`,
  b_doorway: `<path d="M4 4.500h16v15h-5V9H9v10.500H4z" ${FS}/>`,
  b_door: `<path d="M7 3.500h10v17H7z" ${FS}/><path d="M10.300 3.500v17M13.700 3.500v17"/><circle cx="15.300" cy="12.500" r=".8" ${F}/>`,
  b_window: `<path d="M4 4.500h16v15H4z" ${FS}/><path d="M8.500 8.500h7v6h-7zM12 8.500v6"/>`,
  b_ceiling: `<path d="M3 9l9-4 9 4-9 4z" ${FS}/><path d="M3 9v1.800l9 4 9-4V9"/><path d="M6 13.500V19M18 13.500V19" opacity=".6"/>`,
  b_roof: `<path d="M12 4L3 14h4l5-5.800L17 14h4z" ${FS}/><path d="M6 14v6M18 14v6" opacity=".6"/><path d="M6.500 10.500l2 2.300M17.500 10.500l-2 2.300"/>`,
  b_stairs: `<path d="M3.500 20v-4H8v-4h4.500V8H17V4h3.500v16z" ${FS}/>`,
  b_railing: `<path d="M3.500 8h17M3.500 13h17M5 6v14M12 6v14M19 6v14"/>`,
  b_spikes: `<path d="M3.500 19L8 5l2.500 14M9.500 19L14 5l2.500 14M14.500 19L19 7l2 12z" ${FS}/><path d="M2.500 16.500h19"/>`,
  b_chest: `<path d="M3.500 11c0-3 1.500-5 4-5h9c2.500 0 4 2 4 5v8.500h-17z" ${FS}/><path d="M3.500 11.500h17M10.300 10h3.400v4h-3.400z"/>`,
  b_bed: `<path d="M3.500 5v14M3.500 16h17v3M20.500 16v-3.500a2 2 0 0 0-2-2h-8V16" ${FS}/><circle cx="7" cy="12" r="2"/>`,
  b_bench: `<path d="M3 9h18v3H3z" ${FS}/><path d="M5 12v8M19 12v8M5 17h14"/><path d="M8 9V6.500h5V9"/>`,
  b_forge: `<path d="M5 20.500L7.500 9h9L19 20.500z" ${FS}/><path d="M10 9V4h4v5"/><path d="M12 12.500c1.600 1.500 2.300 2.800 2.300 4a2.300 2.300 0 0 1-4.600 0c0-1.200.8-2 1.500-2.700.2.600.5.900.8 1 .2-.7.200-1.500 0-2.300z"/>`,

  // ---------------------------------------------------------------- HUD glyphs
  health: `<path d="M9 3.5h6v5.5h5.5v6H15v5.5H9V15H3.5V9H9z" ${FS}/>`,
  stamina: `<path d="M13.2 2.5L5.5 13.2h5.6l-1 8.3 7.9-10.8h-5.7z" ${FS}/>`,
  food: `<path d="M7 3v6.5a2 2 0 0 0 2 2V21M9 3v6M11 3v6.5a2 2 0 0 1-2 2"/><path d="M17 21V3c-2 1-3.2 4-3.2 8.2H17" ${FS}/>`,
  water: `<path d="M12 3c3.6 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 2.4-6.5 6-11z" ${FS}/><path d="M9.2 14.5a2.8 2.8 0 0 0 2.6 2.7" opacity=".7"/>`,
  oxygen: `<circle cx="9" cy="15" r="4.5" ${FS}/><circle cx="16.2" cy="7.8" r="3"/><circle cx="17.6" cy="16" r="1.6"/>`,
  heat: `<path d="M12 2.5c3.4 3.4 5.4 6.4 4.8 9.6-.5 2.6-2.5 4.3-4.8 4.3s-4.3-1.7-4.8-4.3c-.5-2.5 1-5 3.1-6.5.4 1.8 1.2 2.8 2 3.2.5-2 .3-4.2-.3-6.3z" ${FS}/><path d="M6 20h12"/>`,
  compass: `<circle cx="12" cy="12" r="9"/><path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z" ${FS}/>`,
  objective: `<path d="M12 3l8 9-8 9-8-9z" ${FS}/><circle cx="12" cy="12" r="1.6" ${F}/>`,
  plane: `<path d="M12 3c.9 0 1.4.8 1.4 2v3.6H21v2.6h-7.6v5.4l3 .9V19H7.6v-1.5l3-.9v-5.4H3V8.6h7.6V5c0-1.2.5-2 1.4-2z" ${FS}/>`,
  skull: `<path d="M12 3a7 7 0 0 0-7 7c0 2.6 1.2 4.4 3 5.4V19h8v-3.6c1.8-1 3-2.8 3-5.4a7 7 0 0 0-7-7z"/><circle cx="9.3" cy="10.5" r="1.6" ${F}/><circle cx="14.7" cy="10.5" r="1.6" ${F}/><path d="M10 19v2M14 19v2M12 13.6l-.9 1.6h1.8z"/>`,
  eye: `<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3" ${FS}/>`,
  eye_off: `<path d="M3 12s3.6-5 9-5 9 5 9 5"/><path d="M5.5 14.5l-1.8 2M9.2 16.2l-.8 2.4M14.8 16.2l.8 2.4M18.5 14.5l1.8 2"/><path d="M3 12c2.2 2.6 5.2 4.2 9 4.2s6.8-1.6 9-4.2"/>`,
  poi: `<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" ${FS}/><circle cx="12" cy="10" r="2.3"/>`,
  enemy: `<path d="M5 6h14l-7 12z" ${F}/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5"/>`,
  close: `<path d="M6 6l12 12M18 6L6 18"/>`,
  info: `<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>`,
  warn: `<path d="M12 3.5l9.5 16.5h-19z" ${FS}/><path d="M12 10v4.5M12 17v.4"/>`,
  discovery: `<circle cx="7" cy="15.5" r="3.6" ${FS}/><circle cx="17" cy="15.5" r="3.6" ${FS}/><path d="M10.6 15.5h2.8M4.6 12.5L6.8 5.5h3l.6 7M19.4 12.5l-2.2-7h-3l-.6 7"/>`,
  player: `<path d="M12 2.5l7 18.5-7-4.2-7 4.2z" ${F}/>`,
  save: `<path d="M5 4h11l3 3v13H5z" ${FS}/><path d="M8 4v5h7V4M8 20v-6h8v6"/>`,
  crosshair: `<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>`,
  radio: `<rect x="3" y="9" width="18" height="12" rx="1.5" ${FS}/><path d="M7 9l10-5"/><circle cx="8.5" cy="15" r="2.5"/><path d="M14 13h4M14 16h4"/>`,
  hand: `<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4.4-2.6 7.5-6.5 7.5-2.4 0-4-1.2-5.2-3.4L3.6 13.6a1.4 1.4 0 0 1 2.3-1.6L8 14.5" ${FS}/>`,
};

const SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

/** Returns an <svg> string for an icon key (falls back to a neutral box). */
export function icon(key, cls = '') {
  const inner = ICONS[key] || `<rect x="5" y="5" width="14" height="14" rx="2" ${FS}/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.8-.9 1.4v.3M12 16.4v.1"/>`;
  return `<svg class="ic${cls ? ' ' + cls : ''}" ${SVG_ATTRS}>${inner}</svg>`;
}

/** Category of an item (used for tinting and labels). */
export function itemCategory(item) {
  if (!item) return 'misc';
  if (item.part) return 'part';
  if (item.key) return 'key';
  if (item.equip) return ['pistol', 'rifle', 'bow', 'spear', 'club'].includes(item.equip) ? 'weapon' : 'tool';
  if (item.saddle) return 'saddle';
  if (item.build) return 'build';
  if (item.placeable) return 'tool';
  const c = item.consumable;
  if (c) {
    if (c.health && !c.food && !c.water) return 'med';
    if (c.water && !c.food) return 'water';
    return 'food';
  }
  if (/ammo|arrow/.test(item.icon || '')) return 'ammo';
  return 'resource';
}

export const CATEGORY_LABEL = {
  part: 'Plane part', key: 'Key item', weapon: 'Weapon', tool: 'Tool', med: 'Medical',
  water: 'Water', food: 'Food', ammo: 'Ammunition', resource: 'Resource', misc: 'Item', saddle: 'Saddle', build: 'Building',
};

/** SVG for an item id, tinted by category through a data attribute. */
export function itemIcon(items, id, cls = '') {
  const it = items[id];
  return `<span class="item-ic" data-cat="${itemCategory(it)}">${icon(it ? it.icon : null, cls)}</span>`;
}

/** Raw path data for canvas drawing (map markers). */
export const PATHS = {
  plane: 'M12 3c.9 0 1.4.8 1.4 2v3.6H21v2.6h-7.6v5.4l3 .9V19H7.6v-1.5l3-.9v-5.4H3V8.6h7.6V5c0-1.2.5-2 1.4-2z',
  player: 'M12 2.5l7 18.5-7-4.2-7 4.2z',
};
