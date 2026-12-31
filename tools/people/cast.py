"""Who lives in the city: 12 people. Clothes, hair, skin, girth and height vary by seed in the game, so 12 look like many more.

look: bare   bones that may show skin beside hands and neck     waist  height of the belt, used where colours do not tell
      zone   above the first height it is the shirt, below the second the trousers; in between the colour decides
      folds  under 1 flattens prints and patterns on cloth
wardrobe: upper and lower garment, see src/view/people/clothes.ts
"""
from rig import ID

ARMS = ('Forearm', 'UpperArm')
LEGS = ('Calf', 'Thigh', 'Foot')

CAST = [
    dict(id='f1', gender='f', source='Female_Adult_01', wardrobe=('shirts', 'denim'), look=dict()),
    dict(id='f2', gender='f', source='Female_Adult_17', wardrobe=('shirts', 'denim'), look=dict(bare=ARMS)),
    dict(id='f3', gender='f', source='Female_Adult_02', wardrobe=('shirts', 'skirts'), look=dict(bare=('Calf', 'Foot'))),
    dict(id='f4', gender='f', source='Female_Adult_12', wardrobe=('jackets', 'denim'), look=dict(bare=LEGS)),
    dict(id='f5', gender='f', source='Female_Adult_09', wardrobe=('jackets', 'trousers'), look=dict()),
    dict(id='m1', gender='m', source='Male_Adult_11', armed=True, wardrobe=('plain', 'denim'), look=dict()),
    dict(id='m2', gender='m', source='Male_Adult_01', wardrobe=('shirts', 'trousers'), look=dict(bare=ARMS + LEGS, zone=(1.1, 0.75))),
    dict(id='m3', gender='m', source='Male_Adult_14', wardrobe=('shirts', 'trousers'), look=dict()),
    dict(id='m4', gender='m', source='Male_Adult_09', armed=True, wardrobe=('plain', 'denim'), look=dict(bare=ARMS)),
    dict(id='m5', gender='m', source='Male_Adult_18', wardrobe=('jackets', 'trousers'), look=dict()),
    dict(id='m6', gender='m', source='Male_Adult_20', armed=True, wardrobe=('plain', 'plain'), look=dict()),
    dict(id='m7', gender='m', source='Male_Adult_06', armed=True, wardrobe=('plain', 'plain'), look=dict()),
]
# the brow lies on the same height in all people of one gender: they share one skeleton
for c in CAST:
    c.setdefault('armed', False)
    c['look'].setdefault('brow', 1.70 if c['gender'] == 'm' else 1.628)
