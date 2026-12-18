import test from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import {
  analyzeImageQuality,
  computePufTemplateCommitment,
  decodeImageDataUrl,
  extractPufFeatures,
  matchChallengeAgainstPoseTemplates,
} from './pufVisionEngine.ts';
import { generateSyntheticPufTextureDataUrl } from './pufTestHelpers.ts';

test('CV Engine: decodes PNG, passes quality checks on crisp texture, rejects blank/blurred/glare frames', () => {
  const crispUrl = generateSyntheticPufTextureDataUrl({ seed: 101 });
  const crispDecoded = decodeImageDataUrl(crispUrl);
  const crispQuality = analyzeImageQuality(crispDecoded.roi128, 'POSE_A_NORMAL');
  assert.equal(crispQuality.passed, true);
  assert.ok(crispQuality.sharpnessScore >= 60, `Expected sharpness >= 60, got ${crispQuality.sharpnessScore}`);
  assert.ok(crispQuality.glareRatio <= 18);

  const blankUrl = generateSyntheticPufTextureDataUrl({ seed: 101, blankValue: 120 });
  const blankQuality = analyzeImageQuality(decodeImageDataUrl(blankUrl).roi128, 'POSE_A_NORMAL');
  assert.equal(blankQuality.passed, false);
  assert.ok(blankQuality.reasons.length >= 2);

  const blurryUrl = generateSyntheticPufTextureDataUrl({ seed: 101, blurRadius: 4 });
  const blurryQuality = analyzeImageQuality(decodeImageDataUrl(blurryUrl).roi128, 'POSE_A_NORMAL');
  assert.equal(blurryQuality.passed, false);
  assert.ok(blurryQuality.sharpnessScore < 60);

  const glareUrl = generateSyntheticPufTextureDataUrl({ seed: 101, glarePatch: true });
  const glareQuality = analyzeImageQuality(decodeImageDataUrl(glareUrl).roi128, 'POSE_A_NORMAL');
  assert.equal(glareQuality.passed, false);
  assert.ok(glareQuality.glareRatio > 18);
});

test('CV Engine: high match score for slightly shifted/re-lit genuine surface vs low score for counterfeit texture', () => {
  const refUrl1 = generateSyntheticPufTextureDataUrl({ seed: 2026 });
  const refUrl2 = generateSyntheticPufTextureDataUrl({ seed: 2026, brightnessOffset: 6 });

  const dec1 = decodeImageDataUrl(refUrl1);
  const dec2 = decodeImageDataUrl(refUrl2);

  const templateEntry1 = {
    sampleIndex: 1,
    featureBundle: extractPufFeatures(dec1.roi128),
    referenceStats: analyzeImageQuality(dec1.roi128, 'POSE_A_NORMAL'),
  };
  const templateEntry2 = {
    sampleIndex: 2,
    featureBundle: extractPufFeatures(dec2.roi128),
    referenceStats: analyzeImageQuality(dec2.roi128, 'POSE_A_NORMAL'),
  };

  const genuineChallengeUrl = generateSyntheticPufTextureDataUrl({
    seed: 2026,
    shiftX: 1,
    shiftY: -1,
    brightnessOffset: -8,
    noiseLevel: 5,
  });
  const genuineMatch = matchChallengeAgainstPoseTemplates({
    poseId: 'POSE_A_NORMAL',
    imageDataUrl: genuineChallengeUrl,
    poseTemplates: [templateEntry1, templateEntry2],
  });

  const fakeChallengeUrl = generateSyntheticPufTextureDataUrl({ seed: 889911 });
  const fakeMatch = matchChallengeAgainstPoseTemplates({
    poseId: 'POSE_A_NORMAL',
    imageDataUrl: fakeChallengeUrl,
    poseTemplates: [templateEntry1, templateEntry2],
  });

  assert.ok(
    genuineMatch.breakdown.overallPoseScore >= 680,
    `Expected genuine score >= 680, got ${genuineMatch.breakdown.overallPoseScore}`
  );
  assert.ok(
    fakeMatch.breakdown.overallPoseScore < 600,
    `Expected counterfeit score < 600, got ${fakeMatch.breakdown.overallPoseScore}`
  );
  assert.ok(genuineMatch.breakdown.overallPoseScore > fakeMatch.breakdown.overallPoseScore + 150);
});

test('CV Engine: template commitment hash is deterministic and sensitive to feature changes', () => {
  const c1 = computePufTemplateCommitment({
    sealCode: 'PUF-001',
    productUnitId: 'unit-123',
    algorithmVersion: 'TRUSTMART-CV-ORB-LBP-v3',
    templates: [
      {
        poseId: 'POSE_A_NORMAL',
        sampleIndex: 1,
        imageSha256: 'abc',
        featureDescriptorsJson: '{"a":1}',
        referenceStatisticsJson: '{"q":90}',
      },
    ],
  });
  const c2 = computePufTemplateCommitment({
    sealCode: 'PUF-001',
    productUnitId: 'unit-123',
    algorithmVersion: 'TRUSTMART-CV-ORB-LBP-v3',
    templates: [
      {
        poseId: 'POSE_A_NORMAL',
        sampleIndex: 1,
        imageSha256: 'abc',
        featureDescriptorsJson: '{"a":1}',
        referenceStatisticsJson: '{"q":90}',
      },
    ],
  });
  const c3 = computePufTemplateCommitment({
    sealCode: 'PUF-001',
    productUnitId: 'unit-123',
    algorithmVersion: 'TRUSTMART-CV-ORB-LBP-v3',
    templates: [
      {
        poseId: 'POSE_A_NORMAL',
        sampleIndex: 1,
        imageSha256: 'def',
        featureDescriptorsJson: '{"a":1}',
        referenceStatisticsJson: '{"q":90}',
      },
    ],
  });

  assert.equal(c1.length, 64);
  assert.equal(c1, c2);
  assert.notEqual(c1, c3);
});

test('CV Engine: decodes JPEG via jpeg-js, matches PNG template, and detects gradient asymmetry', () => {
  const width = 160;
  const height = 160;
  const pngRefUrl = generateSyntheticPufTextureDataUrl({
    seed: 5511,
    width,
    height,
  });
  const refDecoded = decodeImageDataUrl(pngRefUrl);
  const templateEntry = {
    sampleIndex: 1,
    featureBundle: extractPufFeatures(refDecoded.roi128),
    referenceStats: analyzeImageQuality(refDecoded.roi128, 'POSE_A_NORMAL'),
  };

  // Encode shifted challenge as JPEG (simulating live browser camera JPEG capture)
  const challengePng = generateSyntheticPufTextureDataUrl({
    seed: 5511,
    width,
    height,
    shiftX: 1,
    brightnessOffset: -4,
  });
  const parsed = PNG.sync.read(Buffer.from(challengePng.replace('data:image/png;base64,', ''), 'base64'));
  const encodedJpeg = jpeg.encode({ data: parsed.data, width, height }, 92);
  const jpegDataUrl = `data:image/jpeg;base64,${Buffer.from(encodedJpeg.data).toString('base64')}`;

  const jpegDecoded = decodeImageDataUrl(jpegDataUrl);
  assert.equal(jpegDecoded.width, 160);
  assert.equal(jpegDecoded.roi128.length, 128 * 128);
  assert.equal(jpegDecoded.imageSha256.length, 64);

  const jpegMatch = matchChallengeAgainstPoseTemplates({
    poseId: 'POSE_A_NORMAL',
    imageDataUrl: jpegDataUrl,
    poseTemplates: [templateEntry],
  });
  assert.ok(
    jpegMatch.breakdown.overallPoseScore >= 680,
    `Expected JPEG challenge match >= 680, got ${jpegMatch.breakdown.overallPoseScore}`
  );

  // Verify directional gradient asymmetry sign for right vs left contrast modulation
  const rightBiasUrl = generateSyntheticPufTextureDataUrl({ seed: 5511, horizontalGradient: 1.2 });
  const leftBiasUrl = generateSyntheticPufTextureDataUrl({ seed: 5511, horizontalGradient: -1.2 });
  const qRight = analyzeImageQuality(decodeImageDataUrl(rightBiasUrl).roi128, 'POSE_C_RIGHT_30');
  const qLeft = analyzeImageQuality(decodeImageDataUrl(leftBiasUrl).roi128, 'POSE_B_LEFT_30');
  assert.ok(qRight.estimatedYawDeg > 0, `Expected positive yaw gradient estimate, got ${qRight.estimatedYawDeg}`);
  assert.ok(qLeft.estimatedYawDeg < 0, `Expected negative yaw gradient estimate, got ${qLeft.estimatedYawDeg}`);
});
