import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, UpdateQuery } from 'mongoose';
import { Types } from 'mongoose';

import type { UpdateBoardDto } from '../dto/update-boards.dto';
import type { BoardDocument } from '../schemas/boards.schema';
import { Board } from '../schemas/boards.schema';

@Injectable()
export class BoardRepository {
  constructor(@InjectModel(Board.name) private readonly boardModel: Model<BoardDocument>) {}

  // RISK: this pipeline is used by getBoardPopulateStages() and affects every board list query.
  // Changes here impact all board listing pages. See also: getBoardProjection(), getBoardPopulateStages().
  private static getProjectPopulatePipeline() {
    return [
      {
        $lookup: {
          from: 'users',
          localField: 'owner',
          foreignField: '_id',
          as: 'owner',
        },
      },
      { $unwind: '$owner' },
      {
        $lookup: {
          from: 'users',
          localField: 'members',
          foreignField: '_id',
          as: 'members',
        },
      },
      {
        $project: {
          _id: 1,
          title: 1,
          description: 1,
          owner: { _id: 1, name: 1, email: 1 },
          members: { _id: 1, name: 1, email: 1 },
        },
      },
    ];
  }

  // RISK: controls which fields are returned in every board list query.
  // Changes here affect all board listing pages.
  private static getBoardProjection() {
    return {
      $project: {
        _id: 1,
        title: 1,
        description: 1,
        owner: { _id: 1, name: 1, email: 1 },
        members: { _id: 1, name: 1, email: 1 },
        projects: 1,
        createdAt: 1,
        updatedAt: 1,
      },
    };
  }

  // RISK: core stage builder for the board list aggregation pipeline.
  // Changes here affect all board listing pages. Called by findAll() and findOne().
  private static getBoardPopulateStages() {
    return [
      {
        $lookup: {
          from: 'users',
          localField: 'owner',
          foreignField: '_id',
          as: 'owner',
        },
      },
      { $unwind: '$owner' },
      {
        $lookup: {
          from: 'users',
          localField: 'members',
          foreignField: '_id',
          as: 'members',
        },
      },
      {
        $lookup: {
          from: 'projects',
          localField: 'projects',
          foreignField: '_id',
          as: 'projects',
          pipeline: BoardRepository.getProjectPopulatePipeline(),
        },
      },
      BoardRepository.getBoardProjection(),
    ];
  }

  async create(data: {
    title: string;
    description?: string;
    owner: Types.ObjectId;
    members: Types.ObjectId[];
    projects?: Types.ObjectId[];
  }): Promise<Board> {
    const board = new this.boardModel(data);
    return await board.save();
  }

  async findByOwner(userId: Types.ObjectId): Promise<Board[]> {
    return await this.boardModel.aggregate<Board>([
      { $match: { owner: userId } },
      ...BoardRepository.getBoardPopulateStages(),
    ]);
  }

  async findByMemberNotOwner(userId: Types.ObjectId): Promise<Board[]> {
    return await this.boardModel.aggregate<Board>([
      { $match: { members: userId, owner: { $ne: userId } } },
      ...BoardRepository.getBoardPopulateStages(),
    ]);
  }

  async findOneWithAccess(boardId: Types.ObjectId, userId: Types.ObjectId): Promise<Board | null> {
    const [board] = await this.boardModel.aggregate<Board>([
      {
        $match: {
          _id: boardId,
          $or: [{ owner: userId }, { members: userId }],
        },
      },
      ...BoardRepository.getBoardPopulateStages(),
      { $limit: 1 },
    ]);
    return board ?? null;
  }

  async findById(id: string): Promise<BoardDocument | null> {
    return await this.boardModel.findById(id).exec();
  }

  async updateById(id: string, updateData: UpdateBoardDto): Promise<BoardDocument | null> {
    return await this.boardModel.findByIdAndUpdate(id, { $set: updateData }, { new: true }).exec();
  }

  async deleteById(id: string): Promise<{ deletedCount: number }> {
    const result = await this.boardModel.deleteOne({ _id: id }).exec();
    return { deletedCount: result.deletedCount };
  }

  async addMember(boardId: string, ownerId: string, memberId: string): Promise<Board | null> {
    return await this.updateMembers(boardId, ownerId, { $addToSet: { members: new Types.ObjectId(memberId) } });
  }

  async removeMember(boardId: string, ownerId: string, memberId: string): Promise<Board | null> {
    return await this.updateMembers(boardId, ownerId, { $pull: { members: new Types.ObjectId(memberId) } });
  }

  private async updateMembers(
    boardId: string,
    ownerId: string,
    update: UpdateQuery<BoardDocument>,
  ): Promise<Board | null> {
    return await this.boardModel
      .findOneAndUpdate({ _id: new Types.ObjectId(boardId), owner: new Types.ObjectId(ownerId) }, update, { new: true })
      .exec();
  }
}
