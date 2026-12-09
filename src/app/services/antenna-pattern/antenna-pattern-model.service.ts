import { Injectable } from '@angular/core';
import { PatternSheet } from './antenna-pattern.types';

/**
 * Options for creating an antenna pattern model
 */
export interface PatternModelOptions {
  /** Maximum attenuation in dB (default: 30) */
  aMax?: number;
  /** Override main gain in dBi (default: from sheet.meta.mainGainDbi or 0) */
  gainMaxDbi?: number;
}

/**
 * Statistics about the pattern model
 */
export interface PatternStats {
  /** Minimum gain in dBi */
  gMin: number;
  /** Maximum gain in dBi */
  gMax: number;
}

/**
 * Queryable antenna pattern model
 */
export interface PatternModel {
  /**
   * Get gain at specified angles
   * @param thetaDeg Elevation angle in degrees [0..360], typically [0..180] for rendering
   * @param phiDeg Azimuth angle in degrees [0..360]
   * @returns Gain in dBi
   */
  getGain(thetaDeg: number, phiDeg: number): number;
  
  /** Statistics about the pattern */
  stats: PatternStats;
}

/**
 * Service for creating queryable antenna pattern models
 * 
 * This service converts PatternSheet data (from XLSX) into a model
 * that can interpolate and synthesize gain values at any angle.
 * 
 * MVP synthesis strategy:
 * - Horizontal H(phi) and Vertical V(theta) are relative attenuation (dB)
 * - Attenuation A = clamp(H(phi) + V(theta), 0, aMax)
 * - Absolute gain G = gainMaxDbi - A
 */
@Injectable({
  providedIn: 'root'
})
export class AntennaPatternModelService {
  private readonly DEFAULT_A_MAX = 30; // dB
  private readonly SAMPLE_STEPS = 36; // For stats estimation (10° steps)

  /**
   * Create a queryable pattern model from sheet data
   * 
   * @param sheet Pattern data from XLSX
   * @param opts Optional parameters (aMax, gainMaxDbi)
   * @returns PatternModel with getGain() function and stats
   */
  createModel(sheet: PatternSheet, opts?: PatternModelOptions): PatternModel {
    const aMax = opts?.aMax ?? this.DEFAULT_A_MAX;
    const gainMaxDbi = opts?.gainMaxDbi ?? sheet.meta.mainGainDbi ?? 0;

    // Validate input data
    this.validateSheet(sheet);

    // Create interpolators for horizontal and vertical patterns
    const horizontalInterp = this.createLinearInterpolator(
      sheet.horizontal.phiDeg,
      sheet.horizontal.gainDb,
      true // Wrap at 360 degrees
    );

    const verticalInterp = this.createLinearInterpolator(
      sheet.vertical.thetaDeg,
      sheet.vertical.gainDb,
      true // Wrap at 360 degrees
    );

    // Debug: sample pattern at key angles (print once)
    
    
    // Create getGain function
    const getGain = (thetaDeg: number, phiDeg: number): number => {
      // Get relative gain from horizontal and vertical patterns (Excel: 0..-30 dB)
      const gH = horizontalInterp(phiDeg);
      const gV = verticalInterp(thetaDeg);

      // Convert negative gain to positive attenuation
      // If gH = 0 (main lobe), attH = 0
      // If gH = -10 (side lobe), attH = 10
      const attH = Math.max(0, Math.min(aMax, -gH));
      const attV = Math.max(0, Math.min(aMax, -gV));

      // Synthesize total attenuation
      const att = Math.max(0, Math.min(aMax, attH + attV));

      // Convert to absolute gain: G = gainMaxDbi - attenuation
      const G = gainMaxDbi - att;

      return G;
    };

    // Calculate stats by sampling the pattern
    const stats = this.calculateStats(getGain, aMax, gainMaxDbi);

    return { getGain, stats };
  }

  /**
   * Validate sheet data
   * @throws Error if data is invalid
   */
  private validateSheet(sheet: PatternSheet): void {
    if (!sheet.horizontal?.phiDeg?.length || !sheet.horizontal?.gainDb?.length) {
      throw new Error('Invalid horizontal pattern: missing phiDeg or gainDb arrays');
    }

    if (!sheet.vertical?.thetaDeg?.length || !sheet.vertical?.gainDb?.length) {
      throw new Error('Invalid vertical pattern: missing thetaDeg or gainDb arrays');
    }

    if (sheet.horizontal.phiDeg.length !== sheet.horizontal.gainDb.length) {
      throw new Error('Horizontal pattern: phiDeg and gainDb arrays have different lengths');
    }

    if (sheet.vertical.thetaDeg.length !== sheet.vertical.gainDb.length) {
      throw new Error('Vertical pattern: thetaDeg and gainDb arrays have different lengths');
    }
  }

  /**
   * Create a linear interpolator for 1D data
   * 
   * @param xValues X coordinates (e.g., angles in degrees)
   * @param yValues Y coordinates (e.g., gain values)
   * @param wrap Whether to wrap at 360 degrees
   * @returns Interpolation function
   */
  private createLinearInterpolator(
    xValues: number[],
    yValues: number[],
    wrap: boolean
  ): (x: number) => number {
    if (xValues.length === 0) {
      return () => 0;
    }

    return (x: number): number => {
      // Wrap angle to [0, 360) if needed
      if (wrap) {
        x = ((x % 360) + 360) % 360;
      }

      // Find surrounding points
      let i0 = 0;
      let i1 = 0;

      // Binary search for efficiency with sorted data
      if (x <= xValues[0]) {
        // Before first point
        if (wrap && xValues[xValues.length - 1] < 360) {
          // Wrap: interpolate between last and first
          i0 = xValues.length - 1;
          i1 = 0;
          const x0 = xValues[i0] - 360;
          const x1 = xValues[i1];
          const t = (x - x0) / (x1 - x0);
          return yValues[i0] + t * (yValues[i1] - yValues[i0]);
        }
        return yValues[0];
      }

      if (x >= xValues[xValues.length - 1]) {
        // After last point
        if (wrap) {
          // Wrap: interpolate between last and first
          i0 = xValues.length - 1;
          i1 = 0;
          const x0 = xValues[i0];
          const x1 = xValues[i1] + 360;
          const t = (x - x0) / (x1 - x0);
          return yValues[i0] + t * (yValues[i1] - yValues[i0]);
        }
        return yValues[xValues.length - 1];
      }

      // Find bracketing indices
      for (let i = 0; i < xValues.length - 1; i++) {
        if (x >= xValues[i] && x <= xValues[i + 1]) {
          i0 = i;
          i1 = i + 1;
          break;
        }
      }

      // Linear interpolation
      const x0 = xValues[i0];
      const x1 = xValues[i1];
      const y0 = yValues[i0];
      const y1 = yValues[i1];

      if (x1 === x0) {
        return y0;
      }

      const t = (x - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    };
  }

  /**
   * Calculate pattern statistics by sampling
   * 
   * Samples the pattern at regular intervals to estimate min/max gain
   * 
   * @param getGain Gain function to sample
   * @param aMax Maximum attenuation (for theoretical bounds)
   * @param gainMaxDbi Maximum gain (for theoretical bounds)
   * @returns Pattern statistics
   */
  private calculateStats(
    getGain: (theta: number, phi: number) => number,
    aMax: number,
    gainMaxDbi: number
  ): PatternStats {
    let gMin = Infinity;
    let gMax = -Infinity;

    // Sample pattern at regular intervals
    const thetaStep = 180 / this.SAMPLE_STEPS;
    const phiStep = 360 / this.SAMPLE_STEPS;

    for (let theta = 0; theta <= 180; theta += thetaStep) {
      for (let phi = 0; phi < 360; phi += phiStep) {
        const g = getGain(theta, phi);
        gMin = Math.min(gMin, g);
        gMax = Math.max(gMax, g);
      }
    }

    // Fallback to theoretical bounds if sampling failed
    if (!isFinite(gMin) || !isFinite(gMax)) {
      gMin = gainMaxDbi - aMax;
      gMax = gainMaxDbi;
    }

    return { gMin, gMax };
  }

  // ==============================
  // Phase 1: Direction-domain adapter
  // ==============================

  normalizeDeg0to360(deg: number): number {
    // handles negative values too
    const v = deg % 360;
    return v < 0 ? v + 360 : v;
  }

  // ==============================
  // Truth API (WP3) - Direct XLSX to Truth Cuts (no canonicalization)
  // ============================================================================

  buildTruthCuts(sheet: PatternSheet): any {
    const H = sheet.horizontal.phiDeg.map((phi, i) => ({
      axis: phi,
      gainDb: sheet.horizontal.gainDb[i]
    }));

    const V = sheet.vertical.thetaDeg.map((theta, i) => ({
      axis: theta,
      gainDb: sheet.vertical.gainDb[i]
    }));

    return { H, V };
  }

  buildTruthHeatmap(sheet: PatternSheet, truth: any): any {
    const relPolicy = 'ABSOLUTE';
    const zMax = Math.max(
      ...sheet.horizontal.gainDb,
      ...sheet.vertical.gainDb
    );

    const H_rel = truth.H.map((pt: any) => pt.gainDb - zMax);
    const V_rel = truth.V.map((pt: any) => pt.gainDb - zMax);

    const phiAxis = truth.H.map((pt: any) => pt.axis);
    const thetaAxis = truth.V.map((pt: any) => pt.axis);

    const Z: number[][] = [];
    for (let ti = 0; ti < thetaAxis.length; ti++) {
      const row: number[] = [];
      for (let pi = 0; pi < phiAxis.length; pi++) {
        const gRel = V_rel[ti] + H_rel[pi];
        row.push(gRel);
      }
      Z.push(row);
    }

    return {
      phiAxis,
      thetaAxis,
      Z,
      H_rel,
      V_rel,
      meta: { relPolicy, zMax }
    };
  }

  getTruthGain(truth: any, thetaDeg: number, phiDeg: number): number {
    const wrap360 = (x: number) => ((x % 360) + 360) % 360;
    const thetaW = wrap360(thetaDeg);
    const phiW = wrap360(phiDeg);

    const thetaIdx = truth.V.findIndex((pt: any) => Math.abs(pt.axis - thetaW) < 0.5);
    const phiIdx = truth.H.findIndex((pt: any) => Math.abs(pt.axis - phiW) < 0.5);

    if (thetaIdx === -1 || phiIdx === -1) {
      return -999;
    }

    return truth.V[thetaIdx].gainDb;
  }

  findBoresight(truth: any): any {
    let maxGainDb = -Infinity;
    let boresight = { thetaMeas0: 0, phi0: 0, zMax: 0 };

    for (const vPt of truth.V) {
      if (vPt.gainDb > maxGainDb) {
        maxGainDb = vPt.gainDb;
        boresight = {
          thetaMeas0: vPt.axis,
          phi0: 0,
          zMax: vPt.gainDb
        };
      }
    }

    for (const hPt of truth.H) {
      if (hPt.gainDb > maxGainDb) {
        maxGainDb = hPt.gainDb;
        boresight = {
          thetaMeas0: 90,
          phi0: hPt.axis,
          zMax: hPt.gainDb
        };
      }
    }

    return boresight;
  }
}
