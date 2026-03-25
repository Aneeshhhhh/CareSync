import express, { Request, Response } from 'express';

const router = express.Router();

export interface Hospital {
  name: string;
  distance: string;
  latitude: number;
  longitude: number;
}

// Fixed realistic demo data for Pune / Solapur
const PUNE_HOSPITALS: Hospital[] = [
  { name: 'Ruby Hall Clinic', distance: '2.1 km', latitude: 18.5268, longitude: 73.8767 },
  { name: 'Sahyadri Super Speciality Hospital', distance: '3.5 km', latitude: 18.5157, longitude: 73.8340 },
  { name: 'Jehangir Hospital', distance: '4.0 km', latitude: 18.5285, longitude: 73.8752 },
];

const SOLAPUR_HOSPITALS: Hospital[] = [
  { name: 'Ashwini Sahakari Rugnalaya', distance: '1.2 km', latitude: 17.6599, longitude: 75.9064 },
  { name: 'Yashodhara Super Speciality Hospital', distance: '2.8 km', latitude: 17.6650, longitude: 75.9000 },
];

/**
 * GET /api/hospitals
 * Query params: city (string)
 */
router.get('/', (req: Request, res: Response) => {
  const city = ((req.query.city as string) || 'pune').toLowerCase();
  
  // Simulate slight network delay for realism, but fast enough for smooth demo
  setTimeout(() => {
    let hospitals;
    if (city.includes('solapur') || city.includes('solopur')) {
      hospitals = SOLAPUR_HOSPITALS;
    } else {
      hospitals = PUNE_HOSPITALS;
    }

    res.json({
      success: true,
      city: city.charAt(0).toUpperCase() + city.slice(1),
      hospitals,
    });
  }, 200);
});

export default router;
