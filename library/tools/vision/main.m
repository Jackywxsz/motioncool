#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#import <CoreImage/CoreImage.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 4) return 1;
        NSURL *source = [NSURL fileURLWithPath:@(argv[2])];
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithURL:source options:@{}];
        if (strcmp(argv[1], "faces") == 0) {
            VNDetectFaceRectanglesRequest *detect = [VNDetectFaceRectanglesRequest new];
            if (![handler performRequests:@[detect] error:NULL]) return 2;
            NSMutableArray *boxes = [NSMutableArray array];
            for (VNFaceObservation *face in detect.results) {
                CGRect b = face.boundingBox;
                [boxes addObject:@{@"x": @(b.origin.x), @"y": @(1 - CGRectGetMaxY(b)),
                                   @"w": @(b.size.width), @"h": @(b.size.height)}];
            }
            NSData *json = [NSJSONSerialization dataWithJSONObject:boxes options:0 error:NULL];
            [[NSFileHandle fileHandleWithStandardOutput] writeData:json];
            return 0;
        }
        if (@available(macOS 14.0, *)) {
            VNGenerateForegroundInstanceMaskRequest *request = [VNGenerateForegroundInstanceMaskRequest new];
            if (![handler performRequests:@[request] error:NULL]) return 2;
            VNInstanceMaskObservation *mask = request.results.firstObject;
            if (!mask.allInstances.count) return 3;
            CVPixelBufferRef pixels = [mask generateMaskedImageOfInstances:mask.allInstances
                fromRequestHandler:handler croppedToInstancesExtent:NO error:NULL];
            if (!pixels) return 4;
            CIImage *image = [CIImage imageWithCVPixelBuffer:pixels];
            CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
            BOOL ok = [[CIContext context] writePNGRepresentationOfImage:image
                toURL:[NSURL fileURLWithPath:@(argv[3])] format:kCIFormatRGBA8 colorSpace:space options:@{} error:NULL];
            CGColorSpaceRelease(space);
            CVPixelBufferRelease(pixels);
            return ok ? 0 : 5;
        }
        return 6;
    }
}
