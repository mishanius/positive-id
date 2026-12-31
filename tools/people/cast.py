"""Who lives in the city: 12 people. Clothes, hair, shoes, skin tone, girth and height vary by seed in the game, so 12 look like many more.

look: bare    bones that may show skin beside hands and neck     waist  height of the belt, used where colours do not tell
      zone    above the first height it is the shirt, below the second the trousers; in between the colour decides
      folds   under 1 flattens prints and patterns on cloth
      covered a knitted mask over the face                       gear   brightness of worn things against the trousers
worn    what gear.py adds; a cap or a hat is only put on by some, by their seed
wardrobe: upper and lower garment, hair (see src/view/people/clothes.ts), how much heavier the heaviest are, in metres round the trunk
"""

ARMS = ('Forearm', 'UpperArm')
LEGS = ('Calf', 'Thigh', 'Foot')

CAST = [
    dict(id='f1', gender='f', source='Female_Adult_01', worn=('sunhat',), wardrobe=('shirts', 'denim', 'any', 0.028)),
    dict(id='f2', gender='f', source='Female_Adult_17', wardrobe=('shirts', 'denim', 'any', 0.03), look=dict(bare=ARMS)),
    dict(id='f3', gender='f', source='Female_Adult_02', wardrobe=('shirts', 'skirts', 'dark', 0.03), look=dict(bare=('Calf', 'Foot'))),
    dict(id='f4', gender='f', source='Female_Adult_12', wardrobe=('jackets', 'denim', 'dark', 0.02), look=dict(bare=LEGS, folds=0.95)),
    dict(id='f5', gender='f', source='Female_Adult_09', worn=('sunhat',), wardrobe=('jackets', 'trousers', 'old', 0.04)),
    dict(id='m1', gender='m', source='Male_Adult_11', armed=True, worn=('cap',), wardrobe=('plain', 'denim', 'dark', 0.012)),
    dict(id='m2', gender='m', source='Male_Adult_01', worn=('cap',), wardrobe=('shirts', 'trousers', 'dark', 0.035), look=dict(bare=ARMS + LEGS, zone=(1.1, 0.75))),
    dict(id='m3', gender='m', source='Male_Adult_14', worn=('cap',), wardrobe=('shirts', 'trousers', 'old', 0.05)),
    dict(id='m4', gender='m', source='Male_Adult_09', armed=True, worn=('cap',), wardrobe=('plain', 'denim', 'dark', 0.012), look=dict(bare=ARMS, folds=0.9)),
    dict(id='m5', gender='m', source='Male_Adult_18', wardrobe=('jackets', 'trousers', 'dark', 0.03)),
    dict(id='m6', gender='m', source='Male_Adult_20', armed=True, wardrobe=('plain', 'plain', 'dark', 0.0), worn=('rig',), look=dict(gear=0.62)),
    dict(id='m7', gender='m', source='Male_Adult_06', armed=True, wardrobe=('plain', 'plain', 'mask', 0.0), worn=('rig',), look=dict(gear=0.62, covered=True)),
]
# the brow lies on the same height in all people of one gender: they share one skeleton
for c in CAST:
    c.setdefault('armed', False)
    c.setdefault('worn', ())
    c.setdefault('look', {}).setdefault('brow', 1.70 if c['gender'] == 'm' else 1.628)
