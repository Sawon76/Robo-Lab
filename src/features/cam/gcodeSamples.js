export const GCODE_SAMPLES = [
  {
    id: 'square-pocket',
    name: 'Square Pocket',
    mode: 'router',
    recommendedToolMm: 12,
    description: 'Two-pass stepped rectangular pocket with rapid safe retracts and climb milling.',
    code: `; Square Pocket (160x120x24mm stock, Z0 = top surface)
G21 ; Millimetres
G90 ; Absolute positioning
G17 ; XY plane
M03 S12000 ; Spindle ON
G00 X0 Y0 Z15 ; Rapid above origin
G00 X-35 Y-25 Z5
G01 Z-6 F350 ; Plunge Pass 1 (-6mm)
G01 X35 Y-25 F900
G01 X35 Y25
G01 X-35 Y25
G01 X-35 Y-25
G01 X-20 Y-12
G01 X20 Y-12
G01 X20 Y12
G01 X-20 Y12
G01 X-20 Y-12
G01 X-6 Y0
G01 X6 Y0
G00 Z15 ; Safe retract
G00 X-22 Y-14 Z2
G01 Z-13 F300 ; Deeper inner pocket (-13mm)
G01 X22 Y-14 F800
G01 X22 Y14
G01 X-22 Y14
G01 X-22 Y-14
G01 X-10 Y-4
G01 X10 Y-4
G01 X10 Y4
G01 X-10 Y4
G01 X-10 Y-4
G00 Z22
M05 ; Spindle OFF
G28 ; Return Home
M30 ; Program End`,
  },
  {
    id: 'circular-boss',
    name: 'Circular Boss & Arcs',
    mode: 'router',
    recommendedToolMm: 6,
    description: 'Demonstrates G02 (CW) and G03 (CCW) circular interpolation with I/J offsets and R radii.',
    code: `; Circular Boss & Arcs (G02 / G03 I,J and R syntax)
G21
G90
G17
M03 S14000
G00 Z15
G00 X-42 Y0 Z5
G01 Z-8 F400
; Outer CCW full circle using I, J center offset
G03 X-42 Y0 I42 J0 F850
G00 Z12
; Inner CW circle using I, J offset
G00 X22 Y0 Z5
G01 Z-12 F350
G02 X22 Y0 I-22 J0 F750
G00 Z12
; Corner fillet slot using R radius syntax
G00 X-60 Y-35 Z5
G01 Z-6 F400
G01 X45 Y-35 F850
G03 X60 Y-20 R15
G01 X60 Y20
G03 X45 Y35 R15
G00 Z22
M05
G28
M30`,
  },
  {
    id: 'letter-r',
    name: 'Engrave Letter "R"',
    mode: 'router',
    recommendedToolMm: 6,
    description: 'Engraves the letter R using straight segments (G01) and a curved bowl (G02).',
    code: `; Engrave Letter "R"
G21
G90
G17
M03 S16000
G00 Z15
; Vertical spine
G00 X-22 Y-34 Z5
G01 Z-7 F350
G01 X-22 Y34 F800
; Top horizontal bar + curved bowl (CW G02) + middle bar
G01 X6 Y34
G02 X6 Y0 R17
G01 X-22 Y0
; Diagonal leg
G00 Z10
G00 X-2 Y0 Z5
G01 Z-7 F350
G01 X24 Y-34 F800
G00 Z22
M05
G28
M30`,
  },
  {
    id: 'grid-drilling',
    name: 'Grid Drilling',
    mode: 'router',
    recommendedToolMm: 6,
    description: '3x3 hole array illustrating rapid G00 positioning followed by plunge-retract drilling.',
    code: `; 3x3 Hole Drilling Array (6mm drill)
G21
G90
M03 S10000
G00 Z15
; Row 1 (Y = -30)
G00 X-40 Y-30 Z5
G01 Z-16 F300
G00 Z8
G00 X0 Y-30
G01 Z-16 F300
G00 Z8
G00 X40 Y-30
G01 Z-16 F300
G00 Z8
; Row 2 (Y = 0)
G00 X40 Y0
G01 Z-16 F300
G00 Z8
G00 X0 Y0
G01 Z-16 F300
G00 Z8
G00 X-40 Y0
G01 Z-16 F300
G00 Z8
; Row 3 (Y = +30)
G00 X-40 Y30
G01 Z-16 F300
G00 Z8
G00 X0 Y30
G01 Z-16 F300
G00 Z8
G00 X40 Y30
G01 Z-16 F300
G00 Z22
M05
G28
M30`,
  },
  {
    id: 'printer-pyramid',
    name: '3D Print Stepped Frame',
    mode: 'printer',
    recommendedToolMm: 3,
    description: 'Additive 3D printing: builds 4 stepped layers upward (+Z) with infill diagonal.',
    code: `; 3D Printer Stepped Shell (Z0 = heated bed)
G21
G90
G17
M03 ; Extruder hotend active
G00 X0 Y0 Z12
; Layer 1 (Z = 2mm)
G00 X-44 Y-32 Z2
G01 X44 Y-32 F1100 E12
G01 X44 Y32 E24
G01 X-44 Y32 E36
G01 X-44 Y-32 E48
G01 X44 Y32 E62
; Layer 2 (Z = 5mm)
G00 X-36 Y-24 Z5
G01 X36 Y-24 F1100 E74
G01 X36 Y24 E86
G01 X-36 Y24 E98
G01 X-36 Y-24 E110
G01 X36 Y24 E122
; Layer 3 (Z = 8mm)
G00 X-28 Y-16 Z8
G01 X28 Y-16 F1100 E132
G01 X28 Y16 E142
G01 X-28 Y16 E152
G01 X-28 Y-16 E162
; Layer 4 (Z = 11mm) - Circular ring
G00 X18 Y0 Z11
G03 X18 Y0 I-18 J0 F1000 E185
G00 Z28
M05 ; Extruder OFF
G28
M30`,
  },
];

export function getCamSampleById(id) {
  return GCODE_SAMPLES.find((s) => s.id === id) || GCODE_SAMPLES[0];
}
