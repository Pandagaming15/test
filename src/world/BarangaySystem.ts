import * as THREE from 'three';
import { findBarangayAtXZ } from '../lib/geoCoords';
import { buildDrapedLineSegments, scaleDrapedLines } from './WaterSystem';
import type { BarangayFeature, PagbilaoDataset } from '../types/geo';

/**
 * Reusable Barangay & Municipal Boundary System.
 * Holds exact dissolved PSA municipal perimeter, all 27 barangay polygons,
 * neighboring municipality outlines, and spatial point-in-polygon lookup.
 */
export class BarangaySystem {
  public readonly group: THREE.Group;
  public readonly municipalBoundaryGroup: THREE.Group;
  public readonly barangayBoundariesGroup: THREE.Group;
  public readonly neighborBoundariesGroup: THREE.Group;
  public readonly selectedBorderGroup: THREE.Group;
  public readonly barangays: BarangayFeature[];

  private readonly dataset: PagbilaoDataset;
  private readonly materials: THREE.Material[] = [];
  private readonly selBorderMat: THREE.LineBasicMaterial;

  constructor(dataset: PagbilaoDataset) {
    this.dataset = dataset;
    this.barangays = dataset.boundaries.barangays;
    this.group = new THREE.Group();
    this.group.name = 'pagbilao_boundary_system';

    const { boundaries } = dataset;

    // 1. Municipal Outer Boundary (exact PSA dissolved outer perimeter)
    this.municipalBoundaryGroup = new THREE.Group();
    this.municipalBoundaryGroup.name = 'municipal_boundary_psa';
    const munMat = new THREE.LineBasicMaterial({ color: 0xf7d08a, transparent: true, opacity: 0.96 });
    const munShadowMat = new THREE.LineBasicMaterial({ color: 0x101820, transparent: true, opacity: 0.65 });
    this.materials.push(munMat, munShadowMat);
    this.municipalBoundaryGroup.add(
      buildDrapedLineSegments(boundaries.municipalOuterChainsXZ, dataset, munMat, 8.5, 65),
      buildDrapedLineSegments(boundaries.municipalOuterChainsXZ, dataset, munShadowMat, 7.2, 65),
    );
    this.group.add(this.municipalBoundaryGroup);

    // 2. All 27 Individual Barangay Boundaries
    this.barangayBoundariesGroup = new THREE.Group();
    this.barangayBoundariesGroup.name = 'barangay_boundaries_27_psa';
    const brgyChains: [number, number][][] = [];
    for (const b of boundaries.barangays) {
      for (const poly of b.polygonsXZ) {
        for (const ring of poly) brgyChains.push(ring);
      }
    }
    const brgyMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.56 });
    this.materials.push(brgyMat);
    this.barangayBoundariesGroup.add(buildDrapedLineSegments(brgyChains, dataset, brgyMat, 5.5, 80));
    this.group.add(this.barangayBoundariesGroup);

    // 3. Neighboring Municipalities
    this.neighborBoundariesGroup = new THREE.Group();
    this.neighborBoundariesGroup.name = 'neighbor_municipalities_psa';
    const neighChains: [number, number][][] = [];
    for (const n of boundaries.neighbors) {
      for (const ln of n.lines) neighChains.push(ln);
    }
    const neighMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.36 });
    this.materials.push(neighMat);
    this.neighborBoundariesGroup.add(buildDrapedLineSegments(neighChains, dataset, neighMat, 6.0, 120));
    this.group.add(this.neighborBoundariesGroup);

    // 4. Active Selected Barangay Border Highlight
    this.selectedBorderGroup = new THREE.Group();
    this.selectedBorderGroup.name = 'selected_barangay_border';
    this.selBorderMat = new THREE.LineBasicMaterial({ color: 0xffe09c, transparent: true, opacity: 1 });
    this.materials.push(this.selBorderMat);
    this.group.add(this.selectedBorderGroup);
  }

  public findBarangayAt(worldX: number, worldZ: number): BarangayFeature | null {
    return findBarangayAtXZ(worldX, worldZ, this.barangays);
  }

  public getBarangayById(id: string | null): BarangayFeature | null {
    if (!id) return null;
    return this.barangays.find((b) => b.id === id) ?? null;
  }

  public setSelectedBorder(barangayId: string | null, exag: number): void {
    while (this.selectedBorderGroup.children.length > 0) {
      const child = this.selectedBorderGroup.children.pop()!;
      if (child instanceof THREE.LineSegments) child.geometry.dispose();
    }
    const found = this.getBarangayById(barangayId);
    if (!found) return;
    const chains: [number, number][][] = [];
    for (const poly of found.polygonsXZ) {
      for (const ring of poly) chains.push(ring);
    }
    this.selectedBorderGroup.add(
      buildDrapedLineSegments(chains, this.dataset, this.selBorderMat, 11.5, 55),
    );
    if (exag !== 1.0) scaleDrapedLines(this.selectedBorderGroup, exag);
  }

  public setVerticalExaggeration(exag: number): void {
    scaleDrapedLines(this.municipalBoundaryGroup, exag);
    scaleDrapedLines(this.barangayBoundariesGroup, exag);
    scaleDrapedLines(this.neighborBoundariesGroup, exag);
    scaleDrapedLines(this.selectedBorderGroup, exag);
  }

  public dispose(): void {
    this.materials.forEach((m) => m.dispose());
    this.group.traverse((o) => {
      if (o instanceof THREE.LineSegments) o.geometry.dispose();
    });
  }
}
