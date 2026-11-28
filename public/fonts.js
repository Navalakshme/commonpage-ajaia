export const fontGroups = [
  ["System fonts", [
    ["default","Default","system-ui"],
    ["arial","Arial","Arial"],
    ["georgia","Georgia","Georgia"],
    ["courier-new","Courier New","Courier New"]
  ]],
  ["Sans serif", [
    ["inter","Inter","Inter"],
    ["dm-sans","DM Sans","DM Sans"],
    ["work-sans","Work Sans","Work Sans"],
    ["nunito-sans","Nunito Sans","Nunito Sans"],
    ["manrope","Manrope","Manrope"]
  ]],
  ["Serif", [
    ["source-serif-4","Source Serif 4","Source Serif 4"],
    ["lora","Lora","Lora"],
    ["playfair-display","Playfair Display","Playfair Display"],
    ["cormorant-garamond","Cormorant Garamond","Cormorant Garamond"]
  ]],
  ["Monospace", [
    ["jetbrains-mono","JetBrains Mono","JetBrains Mono"],
    ["space-mono","Space Mono","Space Mono"]
  ]],
  ["Tamil and Kannada", [
    ["noto-sans-tamil","Noto Sans Tamil","Noto Sans Tamil"],
    ["noto-sans-kannada","Noto Sans Kannada","Noto Sans Kannada"]
  ]]
];

export const fontFamilies = new Map(fontGroups.flatMap(([, choices]) => choices.map(([id, , family]) => [id, family])));

export function fontIdForFamily(value) {
  const name = (value ?? '').split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
  return [...fontFamilies].find(([, family]) => family.toLowerCase() === name)?.[0];
}
