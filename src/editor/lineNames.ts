/** What the connector's toolbar and right-click menu call each choice, in menu order. */
export const lineNames = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' } as const;
export const arrowNames = { end: 'One way', both: 'Both ways', none: 'No arrow' } as const;
export const shapeNames = {
  orthogonal: 'Right angles',
  straight: 'Straight',
  curved: 'Curved',
} as const;

export const keysOf = <T extends object>(names: T) => Object.keys(names) as (keyof T)[];
