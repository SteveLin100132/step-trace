"""StepTrace logo v2 — toolbar-first mark drawn on a 16 px grid (1 px = 16 units in a 256 viewBox).

Three corners of a capture frame, a timeline inside (played = thick, remaining = thin),
and a pointer that takes the place of the bottom-right corner. Fills only, no strokes.

usage: python3 build-logo.py <out dir> <barlow-semi-condensed-700 woff2>
"""
import base64, math, os, sys
OUT, FONT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
NAVY, MID, GOLD, WHITE, BLACK = '#1b4f9c', '#4d84cb', '#ed9b26', '#ffffff', '#000000'
U = 16
CUR = [(0,0),(0,9),(2,7),(3.5,10),(5.1,9.3),(3.7,6.3),(6.3,6.3)]   # pointer, 16-grid units
CUR_AT, CUR_K, CUR_ROUND = (8.6, 6.4), 0.86, 0.25                     # tip position, scale, corner rounding (px)

def R(x, y, w, h, c, r=None):
    r = min(w, h)/2 if r is None else r
    return f'<rect x="{x*U:g}" y="{y*U:g}" width="{w*U:g}" height="{h*U:g}" rx="{r*U:g}" fill="{c}"/>'

def rounded_polygon(pts, d):
    """Polygon grown by d with round convex corners (== a round-joined stroke of width 2d, filled)."""
    n = len(pts)
    area = sum(pts[i][0]*pts[(i+1)%n][1] - pts[(i+1)%n][0]*pts[i][1] for i in range(n))
    o = 1 if area > 0 else -1
    unit = lambda v: (v[0]/math.hypot(*v), v[1]/math.hypot(*v))
    def nout(a, b):
        t = unit((b[0]-a[0], b[1]-a[1])); nn = (t[1], -t[0])
        return nn if o > 0 else (-nn[0], -nn[1])
    path = ''
    for i in range(n):
        pv, v, nx = pts[i-1], pts[i], pts[(i+1) % n]
        n1, n2 = nout(pv, v), nout(v, nx)
        a = (v[0]+d*n1[0], v[1]+d*n1[1]); b = (v[0]+d*n2[0], v[1]+d*n2[1])
        t1 = unit((v[0]-pv[0], v[1]-pv[1])); t2 = unit((nx[0]-v[0], nx[1]-v[1]))
        convex = ((t1[0]*t2[1]-t1[1]*t2[0]) > 0) == (o > 0)
        if convex:
            c = (a[0]-v[0])*(b[1]-v[1]) - (a[1]-v[1])*(b[0]-v[0])
            path += ('M' if i == 0 else 'L') + f'{a[0]:.2f} {a[1]:.2f}A{d:g} {d:g} 0 0 {1 if c > 0 else 0} {b[0]:.2f} {b[1]:.2f}'
        else:
            den = t1[0]*t2[1]-t1[1]*t2[0]
            s = ((b[0]-a[0])*t2[1]-(b[1]-a[1])*t2[0]) / den
            p = (a[0]+s*t1[0], a[1]+s*t1[1])
            path += ('M' if i == 0 else 'L') + f'{p[0]:.2f} {p[1]:.2f}'
    return path + 'Z'

def cursor(c):
    pts = [((CUR_AT[0]+x*CUR_K)*U, (CUR_AT[1]+y*CUR_K)*U) for x, y in CUR]
    return f'<path d="{rounded_polygon(pts, CUR_ROUND*U)}" fill="{c}"/>'

def corner(which, c):
    x, y, sx, sy = {'tl': (1,1,1,1), 'tr': (15,1,-1,1), 'bl': (1,15,1,-1)}[which]
    hx = x if sx > 0 else x-4; vy = y if sy > 0 else y-4
    hy = y if sy > 0 else y-2; vx = x if sx > 0 else x-2
    return R(hx, hy, 4, 2, c, 1) + R(vx, vy, 2, 4, c, 1)

def mark(frame, live):
    g = corner('tl', frame) + corner('tr', frame) + corner('bl', frame)
    g += R(4, 4, 5, 3, frame) + R(8, 5, 4, 1, frame, .5)     # played (3 px) / remaining (1 px), same centre line
    return g + cursor(live)

def svg(body, vb='0 0 256 256', extra=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"><title>StepTrace</title>{extra}{body}</svg>'

files = {
    'symbol.svg': svg(mark(NAVY, MID)),
    'symbol-recording.svg': svg(mark(NAVY, GOLD)),
    'symbol-navy.svg': svg(mark(NAVY, NAVY)),
    'symbol-white.svg': svg(mark(WHITE, WHITE)),
    'symbol-black.svg': svg(mark(BLACK, BLACK)),
}
font = base64.b64encode(open(FONT, 'rb').read()).decode()
style = (f'<style>@font-face{{font-family:"StepTrace Barlow";font-weight:700;'
         f'src:url(data:font/woff2;base64,{font}) format("woff2")}}</style>')
def lockup(frame, live, word):
    return svg(f'<g>{mark(frame, live)}</g><text x="292" y="174" font-family="StepTrace Barlow" font-weight="700" '
               f'font-size="132" letter-spacing="1" fill="{word}">StepTrace</text>', '0 0 900 256', style)
files['lockup.svg'] = lockup(NAVY, MID, NAVY)
files['lockup-white.svg'] = lockup(WHITE, WHITE, WHITE)
files['lockup-black.svg'] = lockup(BLACK, BLACK, BLACK)
for k, v in files.items():
    open(os.path.join(OUT, k), 'w').write(v)
print('\n'.join(sorted(files)))
