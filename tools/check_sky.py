"""Checks the sky positions in docs/assets/sky.js (sun, Moon, planets, one star) against astropy at a few moments.

    python3 tools/check_sky.py        (needs node, numpy and astropy; prints how far apart the two are, in degrees)

Everything should come out well under half a degree, the width of the Moon.
"""
import json,subprocess,numpy as np
from astropy.time import Time
from astropy.coordinates import get_body, ITRS, SkyCoord, solar_system_ephemeris
import astropy.units as u
from astropy.utils import iers
iers.conf.auto_download=False; iers.conf.iers_degraded_accuracy='warn'
import warnings; warnings.filterwarnings('ignore')
solar_system_ephemeris.set('builtin')
times=['2026-12-21T14:00:00Z','2026-03-03T11:30:00Z','2027-08-02T10:00:00Z','2025-06-15T03:00:00Z','2030-01-01T00:00:00Z']
ROOT=__import__('pathlib').Path(__file__).resolve().parent.parent
NODE="""import { sky } from '%s';
const out = [];
for (const iso of process.argv.slice(1)) { const s = sky(Date.parse(iso));
  const ra = 101.28715533 * Math.PI / 180, dec = -16.71611586 * Math.PI / 180, v = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
  out.push({ sun: s.sun, moon: s.moon, planets: s.planets, sirius: s.frame.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) }); }
console.log(JSON.stringify(out));""" % (ROOT/'docs'/'assets'/'sky.js').as_uri()
js=json.loads(subprocess.check_output(['node','--input-type=module','-e',NODE]+times))
def itrs(c,t):
    c=c.transform_to(ITRS(obstime=t)); v=c.cartesian.xyz.value; return v/np.linalg.norm(v), np.linalg.norm(c.cartesian.xyz.to(u.km).value) if c.cartesian.xyz.unit!=u.dimensionless_unscaled else 0
def sep(a,b): return np.degrees(np.arccos(np.clip(np.dot(a,b),-1,1)))
for t,j in zip(times,js):
    T=Time(t.replace('Z',''),scale='utc'); print(t)
    for name in ['sun','moon','mercury','venus','mars','jupiter','saturn']:
        v,d=itrs(get_body(name,T),T)
        mine=j[name]['dir'] if name in('sun','moon') else [p for p in j['planets'] if p['name']==name][0]['dir']
        extra=''
        if name in('sun','moon'): extra=' dist %.1f vs %.1f Re'%(j[name]['dist'],d/6378.137)
        else: extra=' mag %.2f'%[p for p in j['planets'] if p['name']==name][0]['mag']
        print('  %-8s %.3f deg%s'%(name,sep(v,mine),extra))
    s=SkyCoord(ra=101.28715533*u.deg,dec=-16.71611586*u.deg,frame='icrs'); v,_=itrs(s,T); print('  sirius   %.3f deg'%sep(v,j['sirius']), ' moon lit %.3f'%j['moon']['lit'])
